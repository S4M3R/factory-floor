import { externalPickup } from "../src/lib/external-pickup";
import type { Board, MessageView } from "@vercel/board";
import { latest, queueThreads, team } from "../src/lib/board";
import { slug, type Agent } from "../src/lib/factory";
import { current, workers, report, nudge } from "../src/lib/control";
import {
  profile,
  channels,
  scoped,
  accepts,
  matches,
  settle,
  handoff,
} from "../src/lib/pipeline";
import { eligibleInput, scheduledPath } from "../src/lib/schedule";
import { work } from "./work";
import type { SandboxRun } from "../src/lib/live";

function clean(e: unknown) {
  return String(e instanceof Error ? e.message : e)
    .replace(/[A-Za-z0-9_-]{45,}/g, "…")
    .slice(0, 360);
}
async function heartbeat(b: Board, factory: string, state: string) {
  await b.post("factory/" + factory + "/presence", {
    text: JSON.stringify({ state, tools: {} }),
    noSync: true,
  });
}
function available(m: MessageView, a: Agent, owner: string) {
  const task = m.task;
  if (!task || task.owner !== owner || !accepts(a, m)) return false;
  if (a.operation === "monitor")
    return ["ready", "blocked"].includes(task.state);
  return (
    (!task.for || task.for === owner + "+" + slug(a.name)) &&
    (task.state === "ready" ||
      (task.state === "claimed" && Date.parse(task.claim!.until) <= Date.now()))
  );
}
// An explicit pickup must never fall through to a different ready task.
export async function runAgent(
  run: string,
  id: string,
  factory = "content",
  taskId?: string,
  externalVersion?: number,
) {
  const state = await current();
  if (!state.running || state.id !== run) return;
  const f = await latest(team, factory);
  const agent = workers(f).find((n) => n.id === id);
  if (!f || !agent) return;
  const b = profile(team, agent);
  const inputs = channels(f, agent, true);
  // A source agent has no watches. Only pick up its own directed cron tasks.
  const scheduledOnly =
    !inputs.length &&
    agent.schedule &&
    (agent.schedule.enabled || taskId) &&
    eligibleInput(f, agent)?.path === scheduledPath;
  const owner = (await b.me()).principal;
  const tasks = await queueThreads(
    b,
    scheduledOnly ? [scheduledPath] : inputs.map((c) => scoped(c.path)),
  );
  const m = tasks.find(({ message: m }) =>
    externalVersion !== undefined
      ? m.id === taskId && externalPickup(f, agent, m, externalVersion)
      : (!taskId ||
          (m.id === taskId && m.labels["factory.worker"] === agent.id)) &&
        available(m, agent, owner) &&
        (agent.operation !== "monitor" ||
          m.labels["monitor." + slug(agent.name)] !== String(f.revision)) &&
        (scheduledOnly
          ? m.labels["factory.worker"] === agent.id
          : inputs.some((c) => c.path === m.channel && matches(c.filter, m))),
  )?.message;
  if (!m) return heartbeat(b, factory, "watching");
  const cancel = new AbortController();
  const signal = AbortSignal.any([cancel.signal, AbortSignal.timeout(260000)]);
  if (agent.operation === "monitor") {
    const key = "monitor." + slug(agent.name);
    if (m.labels[key] === String(f.revision))
      return heartbeat(b, factory, "watching");
    await heartbeat(b, factory, "working");
    try {
      const { outputs } = await work(agent, m, signal);
      if (outputs.length) await handoff(b, f, agent, m, outputs, true);
    } catch (e) {
      await report(id, undefined, clean(e));
    } finally {
      await b.label(m.id, { set: { [key]: String(f.revision) } });
      await heartbeat(b, factory, "watching");
    }
    return;
  }
  const claim = await b.tasks.claim(m.id, { lease: 180 });
  if (
    externalVersion !== undefined &&
    (claim.task.text !== m.text ||
      claim.task.attachments.map((file) => file.id).join() !==
        m.attachments.map((file) => file.id).join())
  ) {
    await claim.release();
    return;
  }
  const startedAt = new Date().toISOString();
  const { name: agentName, model } = agent;
  let progress: SandboxRun | undefined;
  let last = 0;
  let updates = Promise.resolve();
  function publish(next: SandboxRun) {
    const now = Date.now();
    const changed = next.step !== progress?.step;
    progress = {
      ...next,
      taskId: claim.task.id,
      epoch: claim.epoch,
      agentId: id,
      agentName,
      model,
      startedAt,
      updatedAt: new Date(now).toISOString(),
    };
    // Throttle chatty render logs, never a stage change or the first pickup.
    if (!changed && now - last < 2500) return;
    last = now;
    const snapshot = progress;
    updates = updates.then(() => report(id, snapshot)).catch(() => {});
  }
  publish({
    title: m.text.split("\n")[0].slice(0, 240),
    step: agent.kind === "droid" ? "Picked up" : "Running model",
    logs: [],
  });
  // Board limits typing status to 50 characters; the holder is already shown.
  const status = () =>
    (progress?.step ?? "Working on " + agent.name).slice(0, 50);
  async function finish(error?: string) {
    const now = new Date().toISOString();
    const ended = progress && {
      ...progress,
      step: !error
        ? "Completed"
        : cancel.signal.aborted
          ? "Stopped"
          : progress.step.startsWith("Failed")
            ? progress.step
            : "Failed · " + progress.step,
      error,
      updatedAt: now,
      finishedAt: now,
    };
    await updates;
    if (ended || error) await report(id, ended, error).catch(() => {});
  }
  const timer = setInterval(async () => {
    try {
      const active = await current();
      if (!active.running || active.id !== run) {
        cancel.abort();
        return;
      }
      await claim.renew(180);
      await heartbeat(b, factory, "working");
      await b.typing(m.id, status(), { lease: 90 });
    } catch {
      cancel.abort();
    }
  }, 35000);
  try {
    await Promise.all([
      heartbeat(b, factory, "working"),
      b.typing(m.id, status(), { lease: 90 }),
    ]);
    const { outputs, video, credits } = await work(agent, m, signal, publish);
    signal.throwIfAborted();
    const active = await current();
    if (!active.running || active.id !== run) {
      cancel.abort();
      signal.throwIfAborted();
    }
    if (progress)
      publish({
        ...progress,
        step: video ? "Uploading video to Board" : "Handing off to Board",
      });
    const ids = await settle(b, f, agent, claim, outputs, video, credits);
    if (progress && video && ids.length) {
      const file = (await b.thread(ids[0]).catch(() => undefined))?.message
        .attachments[0];
      if (file)
        progress = {
          ...progress,
          artifactUrl: "/api/thread?id=" + ids[0] + "&file=" + file.id,
        };
    }
    await finish();
    // The scheduled sweep handles missed wakes. The claim is already complete.
    if (ids.length) await nudge().catch(() => {});
  } catch (e) {
    if (cancel.signal.aborted) await claim.release().catch(() => {});
    else await claim.fail(clean(e)).catch(() => {});
    await finish(clean(e));
  } finally {
    clearInterval(timer);
    await heartbeat(b, factory, "watching");
  }
}

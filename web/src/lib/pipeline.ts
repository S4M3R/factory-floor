import { readyReviewer, matchesLabels } from "./review";
import { enabled as linearEnabled } from "./linear";
import type { Board, MessageView, ClaimedTask } from "@vercel/board";
import { recording, recordingText } from "./recording";
import { createHash } from "node:crypto";
import {
  contentPrefix,
  monidURL,
  zernioURL,
  slug,
  types,
  channelPath,
  type Agent,
  type Channel,
  type Factory,
} from "./factory";
import { ownedPosts, creators } from "./sources";
import { callTool } from "./mcp";

export function scoped(path: string) {
  if (!path.startsWith(contentPrefix) || !channelPath.safeParse(path).success)
    throw Error("Only factory/content queues are enabled");
  return path;
}
export const publicBase =
  process.env.FACTORY_PUBLIC_URL ?? "https://sleigh-the-backlog.vercel.app";
export function profile(b: Board, a: Agent) {
  const name = slug(a.name);
  const logo = types[a.kind].logo;
  return b.as(logo ? { name, avatar: publicBase + "/logos/" + logo } : name);
}
export function channels(f: Factory, a: Agent, inputs: boolean) {
  return f.edges
    .filter((e) => (inputs ? e.target : e.source) === a.id)
    .map((e) => {
      const node = f.nodes.find(
        (n) => n.id === (inputs ? e.source : e.target),
      ) as Channel;
      return { ...node, filter: e.filter, ping: e.kind === "pings me" };
    });
}
export function reviewStation(f: Factory, path: string) {
  if (path === recording) return; // Linear owns the recording decision.
  return f.nodes.find(
    (n): n is Agent =>
      n.type === "agent" &&
      n.kind === "person" &&
      channels(f, n, true).some((c) => c.path === path),
  );
}
export function matches(filter: string | undefined, m: MessageView) {
  return matchesLabels(filter, m.labels);
}
// A directed trigger must reach its configured worker, even with other
// subscribers to the same input. Monitors never compete for a claim.
export function accepts(agent: Agent, m: MessageView) {
  const target = m.labels["factory.worker"];
  return agent.operation === "monitor" || !target || target === agent.id;
}
export async function research(
  f: Factory,
  worker?: string,
  scheduledPath?: string,
) {
  const idea = f.nodes.find(
    (n): n is Agent =>
      n.type === "agent" &&
      n.operation === "ideas" &&
      (!worker || n.id === worker),
  );
  if (!idea) throw Error("Add an ideas agent first");
  const source = scheduledPath
    ? { path: scheduledPath }
    : channels(f, idea, true)[0];
  if (!source) throw Error("Connect a research queue to the ideas agent");
  scoped(source.path);
  const owned = idea.tools.find((t) => t.url === zernioURL);
  if (!owned || !idea.tools.some((t) => t.url === monidURL))
    throw Error("Attach Zernio and monid to the ideas agent");
  const posts = ownedPosts(
    await callTool(owned, "analytics_get_analytics", { limit: 10 }),
  );
  const query =
    process.env.FACTORY_RESEARCH_QUERY || "Claude Code agent workflows tips";
  const { videos, cost, runId } = await creators(query);
  const line = (s: string) => s.replace(/\s+/g, " ").slice(0, 175);
  const text = [
    "# Research snapshot · " + query,
    "## Published posts",
    posts
      .map(
        (p, i) =>
          `- Z-${i + 1} · ${p.platform} · ${line(p.content)} · ${p.analytics.views} views${p.analytics.likes !== undefined ? " · " + p.analytics.likes + " likes" : ""} · ${p.platformPostUrl}`,
      )
      .join("\n"),
    "## Reference creators",
    videos
      .map(
        (v, i) =>
          `- M-${i + 1} · ${line(v.channel?.name || v.author?.displayName || "YouTube")} · ${line(v.title)} · ${v.views} views · ${v.url}`,
      )
      .join("\n"),
    "monid " + runId + " · " + cost,
  ].join("\n\n");
  return { path: scoped(source.path), text, worker: idea.id };
}

export async function intake(
  b: Board,
  f: Factory,
  path: string,
  text: string,
  key: string,
  worker?: string,
) {
  const human = reviewStation(f, path);
  const owner = human ? (await b.me()).principal : "";
  const { task } = await b.tasks.create(scoped(path), {
    text,
    noSync: path !== recording || !linearEnabled,
    id: key,
    labels: {
      factory: "content",
      ...(worker ? { "factory.worker": worker } : {}),
    },
    for: human ? owner + "+" + slug(human.name) : undefined,
  });
  if (human)
    await b.tasks.block(task.id, "Review before handoff", {
      kind: "awaiting_approval",
    });
  return task.id;
}
export async function handoff(
  b: Board,
  f: Factory,
  a: Agent,
  source: MessageView,
  outputs: string[],
  monitor = false,
  video?: Buffer,
  credits?: number,
) {
  const ids: string[] = [];
  const attachments =
    video && outputs.length
      ? [
          await b.upload({
            name: "factory-cut.mp4",
            type: "video/mp4",
            data: new Uint8Array(video),
          }),
        ]
      : undefined;
  // The upload is private until a Board message references it. Preserve
  // the finished file even when a destination cannot accept the handoff.
  try {
    const targets = channels(f, a, false);
    if (attachments && !targets.length)
      throw Error("Connect an output channel");
    for (const target of targets) {
      const reviewer = reviewStation(f, target.path);
      for (const [i, text] of outputs.entries()) {
        const key = createHash("sha256")
          .update([source.id, a.id, target.id, i].join("/"))
          .digest("hex");
        const { task } = await b.tasks.create(scoped(target.path), {
          id: "handoff-" + key,
          attachments,
          text:
            target.path === recording && a.operation === "script"
              ? recordingText(source.text, text)
              : text.slice(0, 9800),
          noSync: target.path !== recording || !linearEnabled,
          labels: {
            factory: f.id,
            "agent.type": a.kind,
            source: source.id,
            ...(credits != null ? { "factory.credits": String(credits) } : {}),
          },
          needs: monitor ? [] : [source.id],
          for: reviewer
            ? (await b.me()).principal + "+" + slug(reviewer.name)
            : undefined,
        });
        if (reviewer && ["waiting", "ready"].includes(task.task!.state))
          await b.tasks.block(task.id, "Approve this idea for scripting?", {
            kind: "awaiting_approval",
          });
        ids.push(task.id);
      }
    }
  } catch (error) {
    if (!attachments) throw error;
    await b.reply(source.id, {
      id: "render-" + source.id + "-" + source.task?.epoch,
      text: "Video rendered. Delivery failed, so the finished video is attached here.",
      noSync: true,
      attachments,
    });
    throw Error(
      "Video saved in the task thread. Handoff failed. " +
        (error instanceof Error ? error.message : "Check your output channel."),
    );
  }
  return ids;
}
// Board's claim object keeps the token and epoch on every fenced write.
// Prepare successors while the source is held. Board releases them on complete.
export async function settle(
  b: Board,
  f: Factory,
  a: Agent,
  claim: ClaimedTask,
  outputs: string[],
  video?: Buffer,
  credits?: number,
) {
  const ids = await handoff(
    b,
    f,
    a,
    claim.task,
    outputs,
    false,
    video,
    credits,
  );
  await claim.complete(
    (ids.length
      ? `Handed off to ${ids.join(", ")}\n`
      : outputs.length
        ? ""
        : "No results to hand off."
    )
      .concat(outputs.join("\n\n"))
      .slice(0, 980),
  );
  return ids;
}
export async function approve(b: Board, f: Factory, m: MessageView) {
  scoped(m.channel);
  const ready =
    m.task?.state === "ready" ||
    (m.task?.state === "claimed" &&
      Date.parse(m.task.claim!.until) <= Date.now());
  if (ready) {
    const review = readyReviewer(f, m.channel, {
      state: "ready",
      assignee: m.task?.for,
      labels: m.labels,
    });
    if (!review)
      throw Error(
        "This task needs an unassigned input and a connected person with an output.",
      );
    const actor = profile(b, review.person);
    const claim = await actor.tasks.claim(m.id, { lease: 120 });
    try {
      if (claim.task.text !== m.text)
        throw Error("Task changed. Review the updated idea first.");
      return await settle(actor, f, review.person, claim, [m.text]);
    } catch (error) {
      await claim.release().catch(() => {});
      throw error;
    }
  }
  if (m.task?.state !== "blocked")
    throw Error("This task is no longer awaiting review.");
  const human = reviewStation(f, m.channel);
  if (!human || m.task?.blocked?.kind !== "awaiting_approval")
    return b.tasks.unblock(m.id);
  if (!channels(f, human, false).length)
    throw Error("Connect the approval station to an output first");
  const actor = profile(b, human);
  await b.tasks.unblock(m.id);
  const claim = await actor.tasks.claim(m.id, { lease: 120 });
  try {
    return await settle(actor, f, human, claim, [m.text]);
  } catch (e) {
    await claim
      .block("Handoff failed. Check wiring and retry.", {
        kind: "awaiting_approval",
      })
      .catch(() => {});
    throw e;
  }
}

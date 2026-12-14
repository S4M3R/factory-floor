import { archived } from "./archive";
import { wakePersonal } from "./webhook";
import { send } from "@vercel/queue";
import { team, latest, offline } from "./board";
import { isPersonal, contentPrefix, type Agent } from "./factory";
import { z } from "zod";
import type { SandboxRun } from "./live";

const environment =
  process.env.VERCEL_ENV === "preview" ? "preview" : "production";
const path = contentPrefix + "runtime-" + environment;
const activity = contentPrefix + "activity-" + environment;
export type Run = {
  id: string;
  running: boolean;
  cloud: boolean;
  error?: string;
  sandboxes?: Record<string, SandboxRun>;
  tasks?: Record<string, SandboxRun>;
};
export const pipelineIds = ["content", "editing"] as const;
export const delivery = z.object({
  factory: z.enum(pipelineIds).optional(),
  run: z.string().uuid(),
  agent: z.string().optional(),
  externalVersion: z.number().int().nonnegative().optional(),
  taskId: z.string().min(1).optional(),
  slot: z.number().int().positive().optional(),
  tick: z.number().int().nonnegative().optional(),
});
export const workers = (nodes: Awaited<ReturnType<typeof latest>>) =>
  nodes?.nodes.filter(
    (n): n is Agent =>
      n.type === "agent" && !isPersonal(n.kind) && n.kind !== "person",
  ) ?? [];
// Activity is read newest first. A worker losing its lease may report a late
// error after the next attempt has started. Prefer the higher Board epoch.
export function indexActivity(state: Run, agent: string, report: SandboxRun) {
  const tasks = (state.tasks ??= {});
  const agents = (state.sandboxes ??= {});
  const previous = agents[agent];
  if (
    !previous ||
    (previous.taskId === report.taskId &&
      (report.epoch ?? 0) > (previous.epoch ?? 0))
  )
    agents[agent] = report;
  if (!report.taskId) return;
  const attempt = tasks[report.taskId];
  if (!attempt || (report.epoch ?? 0) > (attempt.epoch ?? 0))
    tasks[report.taskId] = report;
}

export async function current(details = false): Promise<Run> {
  const [controlPage, events] = await Promise.all([
    team.channel(path).messages({ limit: 5 }),
    details ? team.channel(activity).messages({ limit: 70 }) : undefined,
  ]);
  const messages = [...controlPage.messages, ...(events?.messages ?? [])].sort(
    (a, b) => a.createdAt.localeCompare(b.createdAt),
  );
  const state: Run = {
    running: false,
    id: "",
    cloud: !!process.env.VERCEL,
    sandboxes: {},
    tasks: {},
  };
  let control = false;
  for (const m of messages.reverse()) {
    if (
      archived(m) ||
      m.re ||
      m.deleted ||
      m.by.principal !==
        "vercel:project:" + process.env.VERCEL_PROJECT_ID + ":" + environment
    )
      continue;
    const info = JSON.parse(m.text);
    if (!control && info.control) {
      Object.assign(state, { running: info.running, id: info.id });
      control = true;
    }
    if (details && info.agent && info.report)
      indexActivity(state, info.agent, info.report);
    if (
      !state.error &&
      info.error &&
      !control &&
      Date.now() - Date.parse(m.createdAt) < 60000
    )
      state.error = info.error;
  }
  return state;
}
export async function report(
  agent: string,
  progress?: SandboxRun,
  error?: string,
) {
  await team.post(activity, {
    text: JSON.stringify({ agent, report: progress, error }),
    noSync: true,
  });
}
export async function setEnabled(running: boolean) {
  if (!process.env.VERCEL)
    throw Error("Use the deployed editor to control cloud workers");
  const id = crypto.randomUUID();
  await team.post(path, {
    text: JSON.stringify({ control: true, running, id }),
    noSync: true,
  });
  if (running) await wake(id, 0);
  return { id, running, cloud: true };
}
export async function wake(run: string, tick?: number) {
  await send(
    "factory-wake",
    { run, tick },
    {
      delaySeconds: tick ? 45 : 0,
      idempotencyKey: run + "-" + (tick ?? crypto.randomUUID()),
    },
  );
}
export async function nudge() {
  if (!process.env.VERCEL) {
    if (offline) await wakePersonal(team);
    return;
  }
  const state = await current();
  if (state.running) await wake(state.id);
}
export async function fanOut(run: string, tick?: number) {
  const enabled = await current();
  if (!enabled.running || enabled.id !== run) return;
  if (tick !== undefined) await wake(run, tick + 1);
  await Promise.all([
    wakePersonal(team).catch(() =>
      report(
        "personal",
        undefined,
        "Personal webhook delivery failed. Check the saved endpoint.",
      ),
    ),
    ...pipelineIds.map(async (factory) => {
      const agents = workers(await latest(team, factory));
      await Promise.all(
        agents.map((a) =>
          send(
            "factory-wake",
            { run, agent: a.id, factory },
            {
              idempotencyKey: [
                run,
                factory,
                a.id,
                Math.floor(Date.now() / 2500),
              ].join("-"),
            },
          ),
        ),
      );
    }),
  ]);
}

export async function pickUp(
  run: string,
  factory: (typeof pipelineIds)[number],
  agent: string,
  taskId: string,
  externalVersion?: number,
) {
  await send(
    "factory-wake",
    { run, factory, agent, taskId, externalVersion },
    {
      idempotencyKey:
        "pickup-" +
        taskId +
        (externalVersion === undefined
          ? ""
          : "-" + externalVersion + "-" + run),
    },
  );
}

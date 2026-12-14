import { readyReviewer } from "./review";
import type { VideoFile } from "./video";
import { boardName } from "./personal";
import {
  isPersonal,
  isInbox,
  slug,
  type Factory,
  type Station,
} from "./factory";
export type SandboxRun = {
  // Older activity messages have no attempt identity. Never infer it from a title.
  taskId?: string;
  epoch?: number;
  agentId?: string;
  agentName?: string;
  model?: string;
  startedAt?: string;
  updatedAt?: string;
  finishedAt?: string;
  sessionId?: string;
  sandboxId?: string;
  sandboxName?: string;
  error?: string;
  title: string;
  step: string;
  logs: string[];
  artifactUrl?: string;
  credits?: number;
};
export type ThreadItem = {
  by: string;
  text: string;
  files: VideoFile[];
  reactions: Record<string, string[]>;
};
export type Task = {
  video?: VideoFile;
  epoch?: number;
  version?: number;
  replies?: number;
  thread?: string;
  until?: string;
  author?: string;
  assignee?: string;
  personalPool?: boolean;
  readyReview?: string;
  managedBy?: string;
  ownerUrl?: string;
  kind?: string;
  typing?: string;
  labels?: Record<string, string>;
  id: string;
  path: string;
  text: string;
  state: string;
  createdAt: string;
  completedAt?: string;
  actor?: string;
  result?: string;
  needs?: string[];
};
export type ToolStatus = "connected" | "needs auth" | "error" | "unverified";
export type Presence = {
  state: "connected" | "working" | "watching" | "idle" | "away" | "offline";
  tools: Record<string, ToolStatus>;
  at?: number;
};
export type Snapshot = {
  linear?: boolean;
  drive?: boolean;
  posts?: Record<string, number>;
  tasks: Task[];
  agents: Record<string, Presence>;
  avatars: Record<string, string>;
  now: number;
};
export const blank: Snapshot = { tasks: [], agents: {}, avatars: {}, now: 0 };
export function elapsed(ms: number) {
  const mins = Math.floor(ms / 60000);
  return mins < 1
    ? "<1m"
    : mins < 60
      ? mins + "m"
      : mins < 1440
        ? Math.floor(mins / 60) + "h"
        : Math.floor(mins / 1440) + "d";
}
export function stateNow(t: Task, now: number) {
  return t.state === "claimed" && t.until && Date.parse(t.until) <= now
    ? "ready"
    : t.state;
}
export const states = [
  "waiting",
  "ready",
  "claimed",
  "blocked",
  "completed",
  "failed",
  "canceled",
];
const order = [
  "blocked",
  "claimed",
  "ready",
  "waiting",
  "failed",
  "ping",
  "completed",
  "canceled",
];
export function taskTitle(t: Task) {
  return (
    t.text
      .split("\n")[0]
      .replace(/^#+\s*/, "")
      .replaceAll("**", "") || "Untitled task"
  );
}
export function summarize(factory: Factory, snapshot: Snapshot) {
  const channels = factory.nodes
    .filter((n) => n.type === "channel")
    .map((n) => {
      const tasks = snapshot.tasks
        .filter((t) => t.path === n.path)
        .map((t) => {
          const state = stateNow(t, snapshot.now);
          const readyReview = readyReviewer(factory, n.path, {
            ...t,
            state,
          })?.to;
          return { ...t, state, readyReview };
        })
        .sort(
          (a, b) =>
            order.indexOf(a.state) - order.indexOf(b.state) ||
            Date.parse(b.createdAt) - Date.parse(a.createdAt),
        );
      const waiting = tasks.filter((t) =>
        ["waiting", "ready", "blocked"].includes(t.state),
      );
      const oldest = waiting.length
        ? snapshot.now -
          Math.min(...waiting.map((t) => Date.parse(t.createdAt)))
        : 0;
      const counts: Record<string, number> = {};
      for (const task of tasks)
        counts[task.state] = (counts[task.state] ?? 0) + 1;
      const waitingForYou = tasks.filter(
        (t) =>
          !!t.readyReview ||
          (!t.managedBy &&
            t.state === "blocked" &&
            t.kind === "awaiting_approval"),
      ).length;
      const active = tasks.filter(
        (t) => !["failed", "completed", "canceled"].includes(t.state),
      );
      const completed = tasks
        .filter((t) => t.state === "completed")
        .sort(
          (a, b) =>
            Date.parse(b.completedAt ?? b.createdAt) -
            Date.parse(a.completedAt ?? a.createdAt),
        );
      const midnight = new Date(snapshot.now).setHours(0, 0, 0, 0);
      const doneToday = completed.filter(
        (t) => Date.parse(t.completedAt ?? t.createdAt) >= midnight,
      ).length;
      return {
        id: n.id,
        tasks,
        oldest,
        count: waiting.length,
        inbox: isInbox(n.path),
        counts,
        waitingForYou,
        active,
        completed,
        doneToday,
        now: snapshot.now,
      };
    });
  const worst = channels
    .filter((c) => !c.inbox && c.count)
    .sort((a, b) => b.count - a.count || b.oldest - a.oldest)[0];
  return {
    queues: new Map(channels.map((c) => [c.id, c])),
    bottleneck: worst?.id,
  };
}
export type Queue =
  ReturnType<typeof summarize>["queues"] extends Map<string, infer Q>
    ? Q
    : never;
export function presence(n: Station, s: Snapshot) {
  if (n.type !== "agent") return;
  if (isPersonal(n.kind)) {
    const at = s.posts?.[boardName(n)];
    return typeof at === "number" && at > 0
      ? { state: "connected" as const, at, tools: {} }
      : undefined;
  }
  const name = slug(n.name);
  const claimed = s.tasks.some(
    (t) =>
      t.actor?.split(/[+:]/).at(-1) === name &&
      stateNow(t, s.now) === "claimed",
  );
  const beat = s.agents[name];
  const report = beat?.at && s.now - beat.at > 90000 ? undefined : beat;
  return claimed
    ? { state: "working" as const, tools: report?.tools ?? {} }
    : report;
}

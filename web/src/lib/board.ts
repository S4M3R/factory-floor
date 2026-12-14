import { modelForKind } from "./models";
import { originalAccount } from "./review";
import { playable } from "./video";
import { deleteHook, revokeAccess } from "./webhook-store";
import { archived } from "./archive";
import { seenEvent, seenPost } from "./seen";
import { driveConnector } from "./drive";
import { enabled, linearConfig } from "./linear";
import { recordingStep } from "./recording";
import { gzipSync, gunzipSync } from "node:zlib";
import { board, type Board, type MessageView } from "@vercel/board";
import { local } from "@vercel/board/backend-local";
import { z } from "zod";
import {
  sources,
  isPersonal,
  defaultModel,
  isInbox,
  factorySchema,
  type Factory,
} from "./factory";
import type { Snapshot, Task } from "./live";

export const offline = process.env.FACTORY_LOCAL === "1";
export const team = offline
  ? board({ backend: local({ dir: process.env.FACTORY_LOCAL_DIR }) })
  : board({ name: process.env.FACTORY_BOARD || "General", ...linearConfig() });
export const configPath = (id: string) => `factory/${id}/config`;
const matchConfig = /^factory\/([a-z0-9][a-z0-9_-]{0,47})\/config$/;
export class Conflict extends Error {}

export async function latest(b: Board, id: string) {
  // A reply on an older revision must not promote it over a later root.
  const { messages } = await b.channel(configPath(id)).messages({ limit: 20 });
  const msg = messages
    .reverse()
    .find((m) => !m.re && !m.deleted && m.labels.revision);
  if (!msg && messages.length)
    throw Error("Missing revision in config channel");
  if (!msg) return;
  let raw = msg.text;
  if (msg.attachments[0]?.name === "factory.json")
    raw = await (await b.download(msg.attachments[0].id)).text();
  if (msg.attachments[0]?.name === "factory.json.gz") {
    const compressed = await (
      await b.download(msg.attachments[0].id)
    ).arrayBuffer();
    raw = gunzipSync(Buffer.from(compressed), {
      maxOutputLength: 32 * 1024 * 1024,
    }).toString();
  }
  const config = JSON.parse(raw);
  // Read the previous prototype's editor station without enabling its retired tool.
  if (id === "content") {
    for (const node of config.nodes) {
      if (node.kind === "grok" && node.operation === "notify") {
        Object.assign(node, {
          name: "Cheif of staff",
          profile: "s4m3r/chief-of-staff",
          picture: "/logos/grok-bot-chief-of-staff.svg",
          tools: [],
          instructions: "",
          model: "",
          operation: undefined,
          note: "Tells you what needs your attention.",
        });
      }
      if (node.operation !== "render") continue;
      Object.assign(node, {
        name: "edit-droid",
        kind: "droid",
        operation: "edit",
        tools: [],
        sandbox: {
          kind: "vercel",
          repo: "zelto/video-creation",
          status: "ready",
        },
      });
    }
  }
  for (const n of config.nodes) {
    if (n.type !== "agent" || isPersonal(n.kind)) continue;
    if (n.model?.startsWith("local/")) n.model = defaultModel(n.kind);
    if (n.kind === "droid") {
      n.model = modelForKind(n, n.kind);
      // Preserve opt-in for existing scheduled scouts when opening the new toggle.
      if (
        n.schedule &&
        !n.operation &&
        /^Use WebSearch\b/im.test(n.instructions)
      )
        n.webResearch ??= true;
    }
    if (n.sandbox?.kind === "mock") {
      n.sandbox.kind = "vercel";
      n.instructions = n.instructions.replace(
        "blueprint theme",
        "signal theme",
      );
    }
    for (const tool of n.tools) {
      const source = sources.find(
        (t) =>
          tool.url === "/mcp/" + t.name.toLowerCase() ||
          (t.name === "monid" && tool.url === "cli:monid"),
      );
      if (source)
        Object.assign(tool, {
          url: source.url,
          icon: tool.icon || source.icon,
        });
    }
  }
  const f = factorySchema.parse(config);
  if (f.id !== id) throw Error("Invalid factory ID");
  return recordingStep(f);
}
export async function factories(b: Board) {
  const ids: string[] = [];
  let after: string | undefined;
  do {
    const page = await b.channels({ prefix: "factory/", limit: 200, after });
    for (const c of page.channels) {
      const match = matchConfig.exec(c.path);
      if (match) ids.push(match[1]);
    }
    after = page.next ?? undefined;
  } while (after);
  return (await Promise.all(ids.map((id) => latest(b, id)))).filter((f) => !!f);
}
export async function save(b: Board, f: Factory) {
  const previous = await latest(b, f.id);
  if ((previous?.revision ?? 0) !== f.revision) throw new Conflict();
  const next = { ...f, revision: f.revision + 1 };
  // Escape mentions in text so Board cannot replace them with actor IDs.
  const json = JSON.stringify(next).replaceAll("@", "\\u0040");
  const large = Buffer.byteLength(json) > 9900;
  const attachments = large
    ? [
        await b.upload({
          name: "factory.json.gz",
          type: "application/gzip",
          data: gzipSync(json),
        }),
      ]
    : undefined;
  await b.post(configPath(f.id), {
    text: large
      ? JSON.stringify({
          id: f.id,
          revision: next.revision,
          file: "factory.json.gz",
        })
      : json,
    noSync: true,
    attachments,
    labels: { revision: String(next.revision) },
  });
  for (const node of previous?.nodes ?? []) {
    if (
      node.type === "agent" &&
      isPersonal(node.kind) &&
      !next.nodes.some(
        (n) => n.id === node.id && n.type === "agent" && n.kind === node.kind,
      )
    )
      await Promise.all([
        deleteHook(f.id + ":" + node.id),
        revokeAccess(f.id + ":" + node.id),
      ]).catch(() => console.warn("Could not remove agent credentials"));
  }
  return next;
}

// Project grants lack manage. Tasks created on another deployment principal
// remain readable, but edits must go through the owner.
export function managedElsewhere(
  owner?: string,
  project = process.env.VERCEL_PROJECT_ID,
  environment = process.env.VERCEL_ENV,
) {
  if (!owner || !project || !environment || environment === "development")
    return;
  const prefix = "vercel:project:" + project + ":";
  if (owner === prefix + environment) return;
  if (owner === prefix + "preview") return "the preview editor";
  if (owner === prefix + "production") return "the production editor";
  return originalAccount;
}
function task(m: MessageView): Task {
  const t = m.task;
  const clip = m.attachments.find(playable);
  const managedBy = managedElsewhere(t?.owner);
  const host =
    managedBy === "the preview editor"
      ? process.env.FACTORY_REVIEW_PREVIEW_HOST
      : managedBy === "the production editor"
        ? process.env.VERCEL_PROJECT_PRODUCTION_URL
        : undefined;
  return {
    id: m.id,
    version: m.version,
    video: clip && { id: clip.id, name: clip.name, type: clip.type },
    thread: m.thread,
    author: m.author?.handle ?? m.by.profile ?? m.by.actor,
    assignee: t?.for ?? undefined,
    managedBy,
    personalPool:
      (process.env.VERCEL_ENV === "production" &&
        managedBy === originalAccount &&
        t?.owner.startsWith("vercel:user:") &&
        t.state === "ready" &&
        !t.for &&
        !m.labels["factory.worker"]) ||
      undefined,
    ownerUrl:
      host && /^[a-z0-9-]+\.vercel\.app$/i.test(host)
        ? "https://" + host
        : undefined,
    kind: t?.blocked?.kind ?? undefined,
    epoch: t?.epoch,
    until: t?.claim?.until,
    labels: m.labels,
    path: m.channel,
    text: m.text,
    createdAt: m.createdAt,
    state: t?.state ?? "ping",
    actor: t?.claim?.actor,
    result: t?.result ?? t?.blocked?.reason ?? t?.reason ?? undefined,
    needs: t?.needs,
  };
}
const heartbeat = z.object({
  state: z.enum(["working", "idle", "watching", "away", "offline"]),
  tools: z
    .record(z.string(), z.enum(["connected", "needs auth", "error"]))
    .default({}),
});
function beat(agents: Snapshot["agents"], m: MessageView) {
  if (managedElsewhere(m.by.principal)) return;
  const key = m.by.profile ?? m.by.actor.split(/[+:]/).at(-1)!;
  const at = Date.parse(m.createdAt);
  if (at <= (agents[key]?.at ?? 0)) return;
  try {
    agents[key] = { ...heartbeat.parse(JSON.parse(m.text)), at };
  } catch {}
}
export function mergeMessage(
  data: Snapshot,
  id: string,
  paths: string[],
  versions: Map<string, number>,
  m: MessageView,
  completedAt?: string,
) {
  if (archived(m)) return false;
  if (m.channel === "factory/" + id + "/presence") {
    if (!m.re && !m.deleted) beat(data.agents, m);
    return true;
  }
  if (
    m.labels["factory.prototype"] === "true" ||
    !paths.includes(m.channel) ||
    m.version <= (versions.get(m.id) ?? -1)
  )
    return false;
  versions.set(m.id, m.version);
  seenPost(data, m);
  const index = data.tasks.findIndex((t) => t.id === (m.re ?? m.id));
  const old = data.tasks[index];
  if (m.re) {
    if (old) old.replies = (old.replies ?? 0) + 1;
  } else if (m.deleted) {
    if (old) data.tasks.splice(index, 1);
  } else if (m.task || isInbox(m.channel)) {
    const next = task(m);
    if (next.state === "completed")
      next.completedAt = completedAt ?? old?.completedAt;
    if (old) data.tasks[index] = { ...next, replies: old.replies };
    else data.tasks.push(next);
  }
  return true;
}
function avatar(url: string) {
  const app =
    process.env.FACTORY_PUBLIC_URL ?? "https://sleigh-the-backlog.vercel.app";
  return url.startsWith(app + "/logos/") ? url.slice(app.length) : url;
}
export function updateAvatar(
  avatars: Snapshot["avatars"],
  actor: { handle: string; name: string; avatar: string | null },
) {
  const key = actor.handle.toLowerCase();
  const aliases = new Set([
    key,
    actor.name.toLowerCase(),
    key.split("/").at(-1)!,
  ]);
  const old = avatars[key];
  for (const alias of aliases) {
    if (actor.avatar?.startsWith("https://"))
      avatars[alias] = avatar(actor.avatar);
    else if (old && avatars[alias] === old) delete avatars[alias];
  }
}
export async function snapshot(
  b: Board,
  id: string,
  paths: string[],
  recent?: Awaited<ReturnType<Board["poll"]>>,
): Promise<Snapshot> {
  const data: Snapshot = {
    linear: !offline && enabled,
    drive: !!driveConnector && process.env.VERCEL_ENV === "production",
    posts: {},
    tasks: [],
    agents: {},
    avatars: {},
    now: 0,
  };
  const inboxes = paths.filter((p) => isInbox(p));
  const [queue, pings, profiles, beats, introductions, history] =
    await Promise.all([
      readTasks(b, paths, data),
      Promise.all(inboxes.map((channel) => b.threads({ channel, limit: 50 }))),
      b.actors({ limit: 100 }),
      b.threads({ channel: `factory/${id}/presence`, limit: 100 }),
      b.threads({ channel: `factory/${id}/agents`, limit: 100 }),
      recent ?? b.poll({ last: 100, all: true }),
    ]);
  data.now = Date.now();
  for (const { message } of beats.threads)
    if (!archived(message)) beat(data.agents, message);
  for (const actor of profiles.actors) updateAvatar(data.avatars, actor);
  data.tasks = queue;
  for (const p of pings) {
    for (const { message } of p.threads.reverse()) {
      if (archived(message)) continue;
      if (!message.task && !message.deleted) data.tasks.push(task(message));
      seenPost(data, message);
    }
  }
  for (const { message } of [...introductions.threads, ...beats.threads])
    if (!archived(message)) seenPost(data, message);
  for (const ev of history.events) {
    // Actor sightings have no message. Apply the same cutoff as this factory's presence.
    const source = ev.message ?? {
      channel: `factory/${id}/presence`,
      createdAt: ev.createdAt,
    };
    if (!archived(source)) seenEvent(data, ev);
  }
  return data;
}
// Hosted Board lists thread roots efficiently per exact channel.
// Reading a subtree of tasks also scans the unrelated presence history.
export async function queueThreads(b: Board, paths: string[]) {
  const threads = [];
  for (let i = 0; i < paths.length; i += 6) {
    const pages = await Promise.all(
      paths.slice(i, i + 6).map(async (channel) => {
        const roots = [];
        let before: string | undefined;
        do {
          const page = await b.threads({ channel, limit: 100, before });
          roots.push(
            ...page.threads.filter(
              ({ message: m }) =>
                m.task &&
                !m.deleted &&
                !archived(m) &&
                m.labels["factory.prototype"] !== "true",
            ),
          );
          before = page.older ?? undefined;
        } while (before);
        return roots;
      }),
    );
    threads.push(...pages.flat());
  }
  return threads.sort((a, b) =>
    a.message.createdAt.localeCompare(b.message.createdAt),
  );
}
async function readTasks(b: Board, paths: string[], data: Snapshot) {
  const threads = await queueThreads(b, paths);
  for (const { message } of threads) seenPost(data, message);
  const result = threads.map(({ message, replies }) => ({
    ...task(message),
    replies,
  }));
  // Task roots carry creation time, but only task.completed records when work finished.
  // Read per queue so heartbeats and other channels cannot evict the latest completions.
  const completed = result.filter((t) => t.state === "completed");
  const channels = [...new Set(completed.map((t) => t.path))];
  const times = new Map<string, string>();
  for (let i = 0; i < channels.length; i += 5) {
    await Promise.all(
      channels.slice(i, i + 5).map(async (channel) => {
        const history = await b
          .poll(
            {
              channel,
              all: true,
              last: 100,
              label: { "board.task": "completed" },
            },
            AbortSignal.timeout(3000),
          )
          .catch(() => undefined);
        for (const event of history?.events ?? []) {
          if (event.type === "task.completed" && event.message)
            times.set(event.message.id, event.createdAt);
        }
      }),
    );
  }
  for (const t of completed) t.completedAt = times.get(t.id);
  return result;
}

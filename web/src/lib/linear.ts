import { type Board, type ThreadView, type Watcher } from "@vercel/board";
import { linear } from "@vercel/board/sync-linear";
import { getToken } from "@vercel/connect";
import {
  recording,
  footage,
  revisedScript,
  recordingInstructions,
} from "./recording";
import { driveConnector, droidDrive } from "./drive";
import { findClip } from "./clip";
import { archived } from "@/lib/archive";

const connector = process.env.FACTORY_LINEAR_CONNECTOR?.trim();
const key = process.env.FACTORY_LINEAR_TEAM?.trim().toUpperCase();
export const enabled = Boolean(
  process.env.VERCEL_ENV === "production" &&
  process.env.FACTORY_LOCAL !== "1" &&
  connector &&
  key &&
  /^[A-Z0-9_]+$/.test(key) &&
  !process.env.BOARD_URL,
);

export function linearToken() {
  if (!connector) throw Error("Linear is not connected");
  return getToken(connector, { subject: { type: "app" } });
}

async function query<T>(
  query: string,
  variables: Record<string, string>,
): Promise<T> {
  const response = await fetch("https://api.linear.app/graphql", {
    method: "POST",
    headers: {
      Authorization: "Bearer " + (await linearToken()),
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ query, variables }),
    signal: AbortSignal.timeout(12000),
  });
  if (!response.ok) throw Error("Linear returned " + response.status);
  const result = await response.json();
  if (result.errors?.length || !result.data)
    throw Error("Linear request failed");
  return result.data;
}

type Issue = {
  identifier: string;
  url: string;
  description: string | null;
  assignee: { id: string } | null;
  state: { type: string };
  comments: { nodes: { body: string }[] };
  attachments: { nodes: { url: string }[] };
};

async function issueFor(id: string) {
  return query<{ issue: Issue; viewer: { id: string; app: boolean } }>(
    `query Recording($id: String!) {
    viewer { id app }
    issue(id: $id) {
      identifier url description assignee { id } state { type }
      attachments(first: 50) { nodes { url } }
      comments(first: 50, orderBy: createdAt) { nodes { body } }
    }
  }`,
    { id },
  );
}

// Create the dependent task before completing its prerequisite. A repeated event
// or a retry after a partial write must never produce a second edit.
export async function finishRecording(
  b: Board,
  thread: ThreadView,
  links: string[],
) {
  const { message: m, replies } = thread;
  if (
    m.channel !== recording ||
    archived(m) ||
    m.task?.state !== "ready" ||
    m.labels.state !== "completed"
  )
    return;
  const comments = replies.filter((r) => !r.deleted).reverse();
  const files = [...comments, m]
    .flatMap((r) => r.attachments)
    .filter((a) => a.type.startsWith("video/"));
  const clip = files.length
    ? undefined
    : findClip([...comments.map((r) => r.text), ...links]);
  const claim = await b.tasks.claim(m.id, { lease: 60 });
  try {
    const { task } = await b.tasks.create(footage, {
      id: "recording-" + m.id,
      needs: [m.id],
      noSync: true,
      labels: {
        source: m.id,
        "factory.clip": files.length ? "board" : (clip?.kind ?? "missing"),
      },
      attachments: files.map((file) => file.id),
      text:
        revisedScript(replies, m.by.principal, clip?.url) ??
        [
          m.text.split("\n")[0].replace(/^Record:\s*/, "# Script · "),
          clip?.url,
          m.text
            .split("\n")
            .slice(1)
            .join("\n")
            .replace(recordingInstructions, "")
            .trim(),
        ]
          .filter(Boolean)
          .join("\n\n")
          .slice(0, 9990),
    });
    const unavailable =
      clip?.kind === "drive" && !driveConnector && !droidDrive;
    if (
      (!clip || unavailable) &&
      !files.length &&
      task.task?.state === "waiting"
    )
      await b.tasks.block(
        task.id,
        unavailable
          ? "Drive link saved but not fetched. Attach the video here to continue."
          : "No clip found. Attach a video here to continue.",
        { kind: "needs_input" },
      );
    await claim.complete("Recorded · footage #" + task.id);
    return task.id;
  } catch (e) {
    await claim.release().catch(() => {});
    throw e;
  }
}

export function recordingIssueId(
  targets: ReadonlyArray<{
    key: string;
    message?: string | null;
    thread?: string | null;
  }>,
  teamKey: string | undefined,
) {
  if (!teamKey) return;
  const target = targets.find(
    (t) =>
      (t.key === "linear" || t.key === "sleigh-the-backlog/linear") &&
      t.message === "issue" &&
      t.thread?.startsWith("linear:" + teamKey + ":") &&
      t.thread.split(":").length === 3,
  );
  return target?.thread?.split(":")[2];
}

const watcher: Watcher = {
  tail: recording + " --all",
  async run({ event, board: b }) {
    const m = event.message;
    if (!m?.task || m.re || m.channel !== recording || m.deleted || archived(m))
      return;
    const receipt =
      event.type === "message.synced" &&
      event.payload.external.message === "issue";
    const done =
      event.type === "labels.changed" &&
      event.payload.set.state === "completed";
    if (
      !receipt &&
      !done &&
      !(event.type === "task.ready" && m.labels.state === "completed")
    )
      return;
    if (m.task.owner !== (await b.me()).principal) return;
    const id = recordingIssueId((await b.sync(m.id)).targets, key);
    if (!id) return;
    const { issue, viewer } = await issueFor(id);
    if (!issue.identifier.startsWith(key + "-")) return;
    if (receipt || !m.labels["linear.url"]) {
      const url = issue.url.split("/issue/")[0] + "/issue/" + issue.identifier;
      await b.label(m.id, {
        set: { "linear.url": url, issue: issue.identifier },
      });
      if (
        receipt &&
        !issue.assignee &&
        !viewer.app &&
        issue.state.type !== "completed"
      )
        await query(
          `mutation AssignRecording($id: String!, $user: String!) {
          issueUpdate(id:$id, input:{assigneeId:$user}) { success }
        }`,
          { id, user: viewer.id },
        ).catch(() => {});
    }
    if (issue.state.type !== "completed") return;
    const thread = await b.thread(m.id);
    const edit = await finishRecording(b, thread, [
      ...issue.comments.nodes.map((c) => c.body),
      ...issue.attachments.nodes.map((a) => a.url),
      issue.description?.replace(m.text, "") ?? "",
    ]);
    // The periodic worker sweep still picks up the task if the immediate wake fails.
    if (edit)
      await import("./control").then(({ nudge }) => nudge()).catch(() => {});
  },
};

export function linearConfig() {
  if (!enabled || !key || !connector) return {};
  return {
    basePath: "/api/board",
    sync: {
      linear: linear(connector, async (sync) => {
        // Only accept events for issues this deployment already mirrors.
        if (sync.direction === "in") {
          if (sync.channel === key) await sync.import();
          return;
        }
        const m = sync.message;
        if (m.channel !== recording || archived(m)) return;
        // A new reply can still belong to a recording from before the reset.
        if (m.re) {
          const { team } = await import("./board");
          if (archived((await team.thread(m.re)).message)) return;
        }
        if (sync.target === null) {
          if (/^Record: \S/.test(m.text)) await sync.start(key);
          return;
        }
        if (sync.channel === key)
          await sync.deliver({ render: ({ message }) => message.text });
      }),
    },
    watch: { recordings: watcher },
  };
}

import type { ReadableStream } from "node:stream/web";
import { Readable } from "node:stream";
import type { MessageView } from "@vercel/board";
import { archived } from "../src/lib/archive";
import type { Sandbox } from "@vercel/sandbox";
import { team } from "../src/lib/board";
import { linearToken } from "../src/lib/linear";
import { driveConnector, driveVideo, droidDrive } from "../src/lib/drive";
import { footage, textOnlyBrief, isRenderReply } from "../src/lib/recording";
import { findClip } from "../src/lib/clip";

// Board attachments are single-post. Pin the exact original video, then
// authorize it against a completed dependency again when the worker claims it.
export async function rerenderClip(
  message: MessageView,
  replies: MessageView[],
) {
  const source = message.labels["factory.rerender"];
  const owner = message.task?.owner;
  if (
    !owner ||
    message.channel !== footage ||
    message.deleted ||
    archived(message) ||
    message.by.principal !== owner
  )
    throw Error("Invalid footage owner");
  let root = message;
  if (source) {
    if (
      !message.task?.needs.includes(source) ||
      !message.labels["factory.recording"]
    )
      throw Error("Missing footage dependency");
    const original = await team.thread(source);
    root = original.message;
    if (
      root.id !== source ||
      root.channel !== footage ||
      root.deleted ||
      archived(root) ||
      root.task?.state !== "completed" ||
      root.task.owner !== owner ||
      root.by.principal !== owner
    )
      throw Error("Invalid original footage");
    replies = original.replies;
  }
  const file = [
    ...replies
      .filter(
        (r) => !r.deleted && !isRenderReply(r) && r.by.principal === owner,
      )
      .reverse(),
    root,
  ]
    .flatMap((r) => r.attachments)
    .find(
      (a) =>
        a.type.startsWith("video/") &&
        (!source || a.id === message.labels["factory.recording"]),
    );
  if (source && !file) throw Error("Original recording unavailable");
  return file && { source: root.id, id: file.id };
}

export async function recordingSource(id: string) {
  const { message, replies } = await team.thread(id);
  if (
    message.channel !== footage ||
    message.task?.owner !== (await team.me()).principal
  )
    throw Error("Footage must belong to this deployment");
  if (message.labels["factory.rerender"]) {
    const file = await rerenderClip(message, replies);
    if (!file) throw Error("Original recording unavailable");
    return { kind: "board" as const, id: file.id };
  }
  const messages = [
    ...replies.filter((r) => !r.deleted && !isRenderReply(r)).reverse(),
    message,
  ];
  const video = messages
    .flatMap((m) => m.attachments)
    .find((file) => file.type.startsWith("video/"));
  if (video) return { kind: "board" as const, id: video.id };
  const clip = findClip(messages.map((m) => m.text));
  if (!clip) {
    if (textOnlyBrief(message.labels, message.text)) return undefined;
    throw Error("Add a clip or a Google Drive link to this task.");
  }
  if (clip.kind === "drive" && !driveConnector && droidDrive)
    return { kind: "factory" as const, id: clip.id };
  return clip;
}

export async function stageFootage(
  sb: Sandbox,
  clip: Exclude<
    NonNullable<Awaited<ReturnType<typeof recordingSource>>>,
    { kind: "factory" }
  >,
  signal: AbortSignal,
) {
  let response: Response;
  if (clip.kind === "board")
    response = await team.download(clip.id, { signal });
  else if (clip.kind === "drive") response = await driveVideo(clip.id, signal);
  else {
    response = await fetch(clip.url, {
      headers: { Authorization: "Bearer " + (await linearToken()) },
      cache: "no-store",
      signal,
    });
  }
  if (
    !response.ok ||
    !response.body ||
    !/^(video\/|application\/octet-stream)/i.test(
      response.headers.get("content-type") ?? "",
    )
  )
    throw Error(
      "Could not download a video. Check the clip and connector permissions.",
    );
  // The sandbox receives only media bytes. Credentials stay in the worker.
  const result = await sb.runCommand({
    cmd: "sh",
    args: ["-c", "cat > public/recording.mp4 && test -s public/recording.mp4"],
    stdin: Readable.fromWeb(response.body as ReadableStream<Uint8Array>),
    signal,
  });
  if (result.exitCode !== 0) throw Error("Clip transfer to sandbox failed.");
}

// Only deliver the exact file selected in this task's thread. A label alone
// must never grant access to a different Board message's attachments.
export async function savedRender(
  id: string,
  file: string,
  signal: AbortSignal,
  b = team,
) {
  const { message, replies } = await b.thread(id);
  if (
    message.channel !== footage ||
    message.task?.owner !== (await b.me()).principal ||
    !replies.some(
      (r) =>
        !r.deleted &&
        isRenderReply(r) &&
        r.attachments.some(
          (a) =>
            a.id === file &&
            a.name === "factory-cut.mp4" &&
            a.type === "video/mp4",
        ),
    )
  )
    throw Error("Saved video unavailable on this task");
  const video = Buffer.from(
    await (await b.download(file, { signal })).arrayBuffer(),
  );
  if (video.subarray(4, 8).toString() !== "ftyp")
    throw Error("Invalid saved MP4");
  return video;
}

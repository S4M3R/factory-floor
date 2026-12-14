import { team } from "@/lib/board";
import { channelPath, isInbox } from "@/lib/factory";
import type { MessageView } from "@vercel/board";
import { playable } from "@/lib/video";

function byteRange(range: string, size: number) {
  const match = /^bytes=(\d*)-(\d*)$/i.exec(range.trim());
  if (!match || !(match[1] || match[2])) return;
  const start = match[1]
    ? Number(match[1])
    : Math.max(0, size - Number(match[2]));
  const end =
    match[1] && match[2] ? Math.min(Number(match[2]), size - 1) : size - 1;
  if (start <= end) return { start, end };
}

async function attachment(
  req: Request,
  item: MessageView["attachments"][number],
) {
  const type = item.type.split(";")[0].trim().toLowerCase();
  const video = playable(item);
  const headers = new Headers({
    "Cache-Control": "private, no-store, no-transform",
    "X-Content-Type-Options": "nosniff",
    "Content-Type": video ? type : "application/octet-stream",
    "Content-Disposition":
      (video ? "inline" : "attachment") +
      "; filename*=UTF-8''" +
      encodeURIComponent(item.name),
    "Content-Length": String(item.size),
  });
  if (video) headers.set("Accept-Ranges", "bytes");
  if (req.method === "HEAD") return new Response(null, { headers });

  const range = video && req.headers.get("range");
  const part = range ? byteRange(range, item.size) : undefined;
  if (range && !part) {
    headers.set("Content-Range", "bytes */" + item.size);
    headers.set("Content-Length", "0");
    return new Response(null, { status: 416, headers });
  }

  const data = await team.download(item.id, { signal: req.signal });
  if (!data.ok || !data.body) return new Response(null, { status: 502 });
  if (!part) return new Response(data.body, { headers });

  // Board exposes a sequential download. Keep memory bounded even on a
  // 100 MB recording and stop the upstream read at the end of the range.
  const { start, end } = part;
  headers.set("Content-Range", `bytes ${start}-${end}/${item.size}`);
  headers.set("Content-Length", String(end - start + 1));
  let offset = 0;
  const stream = data.body.pipeThrough(
    new TransformStream<Uint8Array, Uint8Array>({
      transform(chunk, controller) {
        const from = Math.max(0, start - offset);
        const to = Math.min(chunk.length, end + 1 - offset);
        if (from < to) controller.enqueue(chunk.subarray(from, to));
        offset += chunk.length;
        if (offset > end) controller.terminate();
      },
    }),
  );
  return new Response(stream, { status: 206, headers });
}

export async function GET(req: Request) {
  const params = new URL(req.url).searchParams;
  try {
    const { message, replies } = await team.thread(params.get("id") ?? "");
    if (
      !message.deleted &&
      channelPath.safeParse(message.channel).success &&
      (message.task || isInbox(message.channel))
    ) {
      const messages = [message, ...replies].filter((m) => !m.deleted);
      const file = params.get("file");
      if (file) {
        const item = messages
          .flatMap((m) => m.attachments)
          .find((a) => a.id === file);
        if (item) return await attachment(req, item);
      } else {
        if (req.method === "HEAD")
          return new Response(null, {
            headers: { "Content-Type": "application/json" },
          });
        return Response.json(
          messages.map((m) => ({
            by: m.author?.handle ?? m.by.profile ?? m.by.actor,
            text: m.text,
            files: m.attachments.map(({ name, id, type }) => ({
              name,
              id,
              type,
            })),
            reactions: m.reactions,
          })),
        );
      }
    }
  } catch {}
  return new Response(null, { status: 404 });
}

export const HEAD = GET;

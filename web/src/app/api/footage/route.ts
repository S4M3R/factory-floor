import { archived } from "@/lib/archive";
import { z } from "zod";
import { team } from "@/lib/board";
import { nudge } from "@/lib/control";
import {
  footage,
  needsClip,
  isRenderReply,
  revisedScript,
  recording,
} from "@/lib/recording";

const input = z.object({
  task: z.string().min(1),
  upload: z.union([
    z.string().regex(/^[\w-]+$/),
    z.object({
      name: z.string().min(1).max(200),
      type: z.string().regex(/^video\/[\w.+-]+$/),
      size: z
        .number()
        .int()
        .positive()
        .max(100 * 1024 * 1024),
      sha256: z.string().length(44),
    }),
  ]),
});

// Only sign a direct upload for a specific missing clip. No video bytes
// traverse the editor API, and the browser gets no Board credentials.
export async function POST(req: Request) {
  if (!req.headers.get("content-type")?.startsWith("application/json"))
    return new Response(null, { status: 415 });
  const data = input.safeParse(await req.json().catch(() => null));
  if (!data.success) return new Response(null, { status: 400 });
  const { task, upload } = data.data;
  const { message, replies } = await team.thread(task);
  if (
    archived(message) ||
    message.id !== task ||
    message.deleted ||
    message.channel !== footage ||
    !message.task ||
    !needsClip(message.task.state, message.labels["factory.clip"]) ||
    [message, ...replies].some(
      (m) =>
        !m.deleted &&
        !isRenderReply(m) &&
        m.attachments.some((a) => a.type.startsWith("video/")),
    ) ||
    message.task.owner !== (await team.me()).principal
  )
    return new Response(null, { status: 409 });
  // Refresh a blocked handoff before releasing its editor. Preserve the Drive
  // URL as provenance, even though the attachment is now the media source.
  const source = message.labels.source;
  if (
    typeof upload === "string" &&
    source &&
    message.task.needs.includes(source) &&
    message.by.profile === "recordings"
  ) {
    const original = await team.thread(source);
    if (
      original.message.channel === recording &&
      original.message.by.principal === message.by.principal
    ) {
      const brief = revisedScript(
        original.replies,
        message.by.principal,
        message.text
          .split("\n")
          .find((line) => line.startsWith("https://drive.google.com/")),
      );
      if (brief && brief !== message.text)
        await team
          .as({ name: "recordings" })
          .edit(task, brief, { revision: message.revision });
    }
  }
  const finish = typeof upload === "string";
  const res = await team.request(
    "/attachments/uploads" + (finish ? "/" + upload : ""),
    {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: new TextEncoder().encode(JSON.stringify(finish ? {} : upload)),
    },
  );
  if (!res.ok) return new Response(null, { status: res.status });
  const result = await res.json();
  if (!finish) return Response.json(result);
  if (!result.attachment.type.startsWith("video/"))
    return new Response(null, { status: 415 });
  await team.reply(task, {
    text: "Recording attached",
    attachments: [result.attachment],
    // Concurrent uploads from the canvas and the inspector share one reply.
    id: "clip-" + task,
    noSync: true,
  });
  await team.label(task, { set: { "factory.clip": "board" } });
  if (message.task.state === "failed") await team.tasks.reopen(task);
  else if (message.task.state === "blocked") await team.tasks.unblock(task);
  await nudge().catch(() => {});
  return Response.json({ ok: true });
}

import { archived } from "@/lib/archive";
import { seenEvent } from "@/lib/seen";
import { updateAvatar, mergeMessage, snapshot, team } from "@/lib/board";
import { channelPath } from "@/lib/factory";
export const maxDuration = 60;
export async function GET(req: Request) {
  const params = new URL(req.url).searchParams;
  const id = params.get("id") ?? "";
  const paths = [...new Set(params.getAll("path"))];
  if (
    !/^[a-z0-9][a-z0-9_-]{0,47}$/.test(id) ||
    paths.length > 500 ||
    !paths.every((p) => channelPath.safeParse(p).success)
  )
    return new Response(null, { status: 400 });
  const encoder = new TextEncoder();
  const channel = paths.every((p) => p.startsWith("factory/" + id + "/"))
    ? "factory/" + id + "/"
    : undefined;
  const ac = new AbortController();
  const { signal } = ac;
  const stop = () => ac.abort();
  req.signal.addEventListener("abort", stop, { once: true });
  const stream = new ReadableStream({
    async start(controller) {
      const end = setTimeout(stop, 51000);
      let tick: ReturnType<typeof setInterval> | undefined;
      try {
        // Capture a cursor first so no post can fall between snapshot and subscription.
        const recent = await team.poll({ last: 100, all: true }, signal);
        const data = await snapshot(team, id, paths, recent);
        const versions = new Map(data.tasks.map((t) => [t.id, t.version ?? 0]));
        let retrying = false;
        const send = () => {
          if (!signal.aborted)
            controller.enqueue(
              encoder.encode(
                "data: " +
                  JSON.stringify({ ...data, now: Date.now(), retrying }) +
                  "\n\n",
              ),
            );
        };
        send();
        tick = setInterval(send, 3000);
        async function typing() {
          for await (const rows of team.listTyping({ channel }, { signal })) {
            for (const task of data.tasks)
              task.typing = rows.find(
                (row) => row.thread === task.thread || row.thread === task.id,
              )?.status;
            send();
          }
        }
        void typing().catch(() => {
          /* Typing is optional. */
        });
        for await (const ev of team.events(
          { after: recent.cursor, all: true },
          {
            signal,
            onState: (state) => {
              retrying = state === "retrying";
            },
          },
        )) {
          // Only an unfiltered feed includes actor.seen. Never forward unrelated messages.
          const seen =
            (!ev.message || !archived(ev.message)) && seenEvent(data, ev);
          if (seen && ev.type === "actor.seen")
            updateAvatar(data.avatars, ev.payload);
          if (
            (ev.message &&
              mergeMessage(
                data,
                id,
                paths,
                versions,
                ev.message,
                ev.type === "task.completed" ? ev.createdAt : undefined,
              )) ||
            seen
          )
            send();
        }
      } catch {
        if (!signal.aborted)
          controller.enqueue(encoder.encode('data: {"error":true}\n\n'));
      } finally {
        clearInterval(tick);
        clearTimeout(end);
        req.signal.removeEventListener("abort", stop);
        if (!signal.aborted || !req.signal.aborted)
          try {
            controller.close();
          } catch {}
        stop();
      }
    },
    cancel: stop,
  });
  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache, no-transform",
      "X-Accel-Buffering": "no",
      "Content-Encoding": "identity",
    },
  });
}

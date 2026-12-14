import { send } from "@vercel/queue";
import { current, pipelineIds, workers } from "@/lib/control";
import { latest, team } from "@/lib/board";
import { dueInput } from "@/lib/schedule";
import { scheduleKey } from "@/lib/scheduled-task";

export async function GET(req: Request) {
  if (
    !process.env.CRON_SECRET ||
    req.headers.get("authorization") !== "Bearer " + process.env.CRON_SECRET ||
    process.env.VERCEL_ENV !== "production"
  )
    return new Response(null, { status: 401 });
  const slot = Math.floor(Date.now() / 60000) * 60000;
  const state = await current();
  if (!state.running) return new Response(null, { status: 204 });
  await Promise.all(
    pipelineIds.map(async (factory) => {
      const f = await latest(team, factory);
      if (!f) return;
      await Promise.all(
        workers(f)
          .filter((a) => dueInput(f, a, slot))
          .map((a) =>
            send(
              "factory-wake",
              { factory, agent: a.id, run: state.id, slot },
              { idempotencyKey: scheduleKey(f.id, a.id, slot) },
            ),
          ),
      );
    }),
  );
  return new Response(null, { status: 204 });
}

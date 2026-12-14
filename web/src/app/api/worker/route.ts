import { scheduledTask } from "@/lib/scheduled-task";
import { latest, team } from "@/lib/board";
import { handleCallback } from "@vercel/queue";
import { runAgent } from "../../../../agents/factory-agent";
import {
  delivery,
  fanOut,
  current,
  workers,
  report,
  pickUp,
} from "@/lib/control";
export const maxDuration = 300;
export const POST = handleCallback(
  async (payload) => {
    const { agent, run, tick, factory, slot, taskId, externalVersion } =
      delivery.parse(payload);
    if (slot !== undefined) {
      if (
        !factory ||
        !agent ||
        process.env.VERCEL_ENV !== "production" ||
        Date.now() - slot > 300000
      )
        return;
      const state = await current();
      if (!state.running || state.id !== run) return;
      const f = await latest(team, factory);
      const a = workers(f).find((n) => n.id === agent);
      if (!f || !a) return;
      // Keep research separate from the worker's full render time budget.
      // Avoid retrying paid source calls on a downstream failure.
      try {
        const id = await scheduledTask(team, f, a, slot);
        if (id) await pickUp(run, factory, agent, id);
      } catch {
        await report(
          agent,
          undefined,
          "Scheduled run failed for " +
            a.name +
            ". Check its input and connections.",
        );
      }
      return;
    }
    if (agent) await runAgent(run, agent, factory, taskId, externalVersion);
    else await fanOut(run, tick);
  },
  { visibilityTimeoutSeconds: 300 },
);

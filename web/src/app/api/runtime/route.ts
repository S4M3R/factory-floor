import { externalPickup } from "@/lib/external-pickup";
import { z } from "zod";
import { scheduledTask } from "@/lib/scheduled-task";
import {
  current,
  setEnabled,
  nudge,
  workers,
  pickUp,
  pipelineIds,
} from "@/lib/control";
import { latest, team } from "@/lib/board";
import { research, intake } from "@/lib/pipeline";
export const maxDuration = 90;
export async function GET() {
  try {
    return Response.json(await current(true));
  } catch {
    return Response.json(
      { error: "Cloud status unavailable" },
      { status: 503 },
    );
  }
}
export async function POST(req: Request) {
  if (
    !req.headers.get("content-type")?.startsWith("application/json") ||
    !process.env.VERCEL
  )
    return new Response(null, { status: 403 });
  try {
    const body = await req.json();
    const { action } = body;
    if (action === "pickup") {
      if (process.env.VERCEL_ENV !== "production")
        throw Error("Open production to run a personal Board task.");
      const { factory, agent, taskId, version } = z
        .object({
          factory: z.enum(pipelineIds),
          agent: z.string().min(1),
          taskId: z.string().min(1),
          version: z.number().int().nonnegative(),
        })
        .parse(body);
      const [state, f, { message }] = await Promise.all([
        current(),
        latest(team, factory),
        team.thread(taskId),
      ]);
      if (!state.running) throw Error("Enable cloud agents first.");
      const worker = workers(f).find((n) => n.id === agent);
      if (
        !f ||
        !worker ||
        message.id !== taskId ||
        !externalPickup(f, worker, message, version)
      )
        throw Error(
          "Task or wiring changed. Review the latest task and its connected Droid.",
        );
      await pickUp(state.id, factory, agent, taskId, version);
      return Response.json({ task: taskId }, { status: 202 });
    }
    if (action === "play") {
      const input = z
        .object({
          factory: z.enum(pipelineIds),
          agent: z.string().min(1),
          revision: z.number().int().positive(),
          requestId: z.uuid(),
        })
        .safeParse(body);
      if (!input.success)
        return Response.json(
          { error: "Invalid agent or revision." },
          { status: 400 },
        );
      const { factory, agent, revision, requestId } = input.data;
      const [state, f] = await Promise.all([current(), latest(team, factory)]);
      if (!state.running)
        throw Error("Enable cloud agents in the sidebar first.");
      if (!f || f.revision !== revision)
        throw Error("Factory changed. Reload before playing this agent.");
      const worker = workers(f).find((a) => a.id === agent);
      if (!worker?.schedule)
        throw Error("Save a schedule for this agent first.");
      const task = await scheduledTask(team, f, worker, {
        requestId,
        beforeCreate: async () => {
          const now = await current();
          if (!now.running || now.id !== state.id)
            throw Error("Cloud agents changed. Try again.");
        },
      });
      if (!task) throw Error("Check the input in this agent’s schedule.");
      try {
        await pickUp(state.id, factory, worker.id, task);
      } catch {
        return Response.json(
          {
            error:
              "Task saved, but pickup could not be confirmed. Check Board before retrying.",
            task,
          },
          { status: 503 },
        );
      }
      return Response.json({ task }, { status: 202 });
    }
    if (action === "stop") return Response.json(await setEnabled(false));
    if (action !== "start" && action !== "run")
      return new Response(null, { status: 400 });
    const factory = await latest(team, "content");
    if (!factory) throw Error("Save Content factory first");
    if (action === "start") return Response.json(await setEnabled(true));
    const { text, path, worker } = await research(factory);
    const task = await intake(
      team,
      factory,
      path,
      text,
      crypto.randomUUID(),
      worker,
    );
    const previous = await current();
    const state = previous.running ? previous : await setEnabled(true);
    if (previous.running) await nudge();
    return Response.json({ ...state, task });
  } catch (e) {
    return Response.json(
      {
        error:
          e instanceof Error ? e.message.slice(0, 250) : "Cloud unavailable",
      },
      { status: 400 },
    );
  }
}

import { createHash } from "node:crypto";
import type { Board } from "@vercel/board";
import type { Factory, Agent } from "./factory";
import { dueInput, eligibleInput, usesResearch } from "./schedule";
import { research, intake } from "./pipeline";

export function scheduleKey(factory: string, agent: string, slot: number) {
  return (
    "cron-" +
    createHash("sha256")
      .update(JSON.stringify([factory, agent, slot]))
      .digest("hex")
  );
}

export async function scheduledTask(
  b: Board,
  f: Factory,
  a: Agent,
  trigger: number | { requestId: string; beforeCreate: () => Promise<void> },
) {
  if (!a.schedule) return;
  const input =
    typeof trigger === "number" ? dueInput(f, a, trigger) : eligibleInput(f, a);
  if (!input) return;
  const text = usesResearch(a)
    ? (await research(f, a.id, input.path)).text
    : a.schedule?.task?.trim() ||
      "Scheduled run · " + a.name + "\n\nFollow your configured instructions.";
  if (typeof trigger !== "number") await trigger.beforeCreate();
  const key =
    typeof trigger === "number"
      ? scheduleKey(f.id, a.id, trigger)
      : "play-" + trigger.requestId;
  return intake(b, f, input.path, text, key, a.id);
}

import type { Agent } from "../factory";
import { modelForKind } from "../models";

// Only reject known Gateway namespaces. Factory also accepts custom IDs.
export function modelInput(agent: Agent, input: string) {
  const model = input.trim();
  if (!model || /\s/.test(model)) return;
  const id = modelForKind({ ...agent, model }, agent.kind);
  if (agent.kind === "droid" && /^(openai|anthropic|google)\//i.test(id))
    return;
  return id;
}

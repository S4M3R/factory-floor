import { isPersonal, slug, type Agent, type Factory } from "./factory";
import { boardName, validProfile } from "./personal";

export function canShareProfile(a: Agent, b: Agent) {
  return isPersonal(a.kind) && a.kind === b.kind;
}

// The current drawing is first so unsaved settings win over saved placements.
export function reusableAgents(list: Factory[]) {
  const seen = new Set<string>();
  const result: { agent: Agent; factory: Factory }[] = [];
  for (const factory of list) {
    for (const agent of factory.nodes) {
      if (agent.type !== "agent") continue;
      const profile = isPersonal(agent.kind)
        ? boardName(agent)
        : slug(agent.name);
      const key = agent.kind + ":" + (profile || agent.id);
      if (seen.has(key)) continue;
      seen.add(key);
      result.push({ agent, factory });
    }
  }
  return result;
}

export function placeAgent(
  f: Factory,
  source: Agent,
  id: string,
  x: number,
  y: number,
): Factory {
  const agent = { ...structuredClone(source), id, x, y };
  if (agent.schedule) agent.schedule.enabled = false;
  // Pin even a name-derived profile so editing the display name of this
  // placement doesn't silently switch the external bot.
  if (isPersonal(source.kind) && validProfile.test(boardName(source)))
    agent.profile = boardName(source);
  return { ...f, nodes: [...f.nodes, agent] };
}

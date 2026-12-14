import { Cron } from "croner";
import {
  contentPrefix,
  monidURL,
  zernioURL,
  isInbox,
  isPersonal,
  type Factory,
  type Agent,
  type Channel,
} from "./factory";

export function nextRun(
  cron: string,
  timezone: string,
  from = new Date(),
): Date | null {
  const pattern = cron.trim();
  if (!timezone || pattern.length > 100 || pattern.split(/\s+/).length !== 5)
    return null;
  try {
    return new Cron(pattern, { timezone, paused: true }).nextRun(from);
  } catch {
    return null;
  }
}

export const scheduledPath = contentPrefix + "scheduled-runs";
export const usesResearch = (a: Agent) =>
  a.operation === "ideas" &&
  [monidURL, zernioURL].every((url) => a.tools.some((t) => t.url === url));

export function eligibleInput(f: Factory, a: Agent): Channel | undefined {
  if (
    !["content", "editing"].includes(f.id) ||
    isPersonal(a.kind) ||
    a.kind === "person" ||
    a.operation === "monitor"
  )
    return;
  const edge = f.edges.find((e) => e.target === a.id && e.kind === "watches");
  if (edge?.filter?.trim()) return;
  const input = edge
    ? f.nodes.find((n) => n.id === edge.source)
    : {
        type: "channel" as const,
        id: "scheduled-runs",
        path: scheduledPath,
        x: 0,
        y: 0,
      };
  if (
    input?.type !== "channel" ||
    !input.path.startsWith(contentPrefix) ||
    isInbox(input.path) ||
    input.path === contentPrefix + "to-record"
  )
    return;
  const reviewed = f.edges.some(
    (e) =>
      f.nodes.some(
        (n) =>
          n.id === e.source && n.type === "channel" && n.path === input.path,
      ) &&
      f.nodes.some(
        (n) => n.id === e.target && n.type === "agent" && n.kind === "person",
      ),
  );
  if (!reviewed) return input;
}

export function dueInput(f: Factory, a: Agent, slot: number) {
  const s = a.schedule;
  if (
    !s?.enabled ||
    nextRun(s.cron, s.timezone, new Date(slot - 1000))?.getTime() !== slot
  )
    return;
  return eligibleInput(f, a);
}

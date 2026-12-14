import { z } from "zod";
import { kinds, type Factory, type Kind } from "./factory";
import { applyPlan, watchPlan } from "./voice/changes";

export const proposal = z.object({
  name: z.string(),
  kind: z.enum(kinds),
  watch: z.string(),
  destination: z.string().nullable(),
  instructions: z.string(),
  filter: z.string().nullable(),
});
export type Proposal = z.infer<typeof proposal>;
export function simpleCommand(
  command: string,
  paths: string[],
): Proposal | undefined {
  const c = command.toLowerCase();
  const watch =
    paths.find((p) => c.includes(p)) ??
    paths.find((p) => c.split(/[^a-z0-9_-]+/).includes(p.split("/").at(-1)!));
  if (!watch || !/(watch|agent|ping|flag)/.test(c)) return;
  const kind: Kind =
    kinds.find((k) => c.split(/[^a-z]+/).includes(k)) ?? "builtin";
  const ping = /ping|notify|alert/.test(c);
  return {
    name: (kind === "builtin" ? watch.split("/").at(-1) : kind) + "-watcher",
    kind,
    watch,
    destination: ping ? "factory/content/people/agustin" : null,
    instructions: command,
    filter: null,
  };
}
export function propose(f: Factory, p: Proposal) {
  return applyPlan(f, watchPlan(f, p)).factory;
}

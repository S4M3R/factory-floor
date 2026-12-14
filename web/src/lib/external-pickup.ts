import type { MessageView } from "@vercel/board";
import { archived } from "./archive";
import { managedElsewhere } from "./board";
import type { Factory, Agent } from "./factory";
import { channels, reviewStation, matches } from "./pipeline";
import { originalAccount } from "./review";
import { recording } from "./recording";

// A user pressing Run authorizes only the exact version they reviewed.
// Normal background sweeps remain restricted to the worker's principal.
export function externalPickup(
  f: Factory,
  a: Agent,
  m: MessageView,
  version: number,
) {
  return (
    process.env.VERCEL_ENV === "production" &&
    a.kind === "droid" &&
    a.operation !== "monitor" &&
    m.version === version &&
    !m.deleted &&
    !archived(m) &&
    m.channel.startsWith("factory/content/") &&
    m.channel !== recording &&
    m.task?.state === "ready" &&
    !m.task.for &&
    managedElsewhere(m.task.owner) === originalAccount &&
    m.task.owner.startsWith("vercel:user:") &&
    !m.labels["factory.worker"] &&
    m.labels["factory.prototype"] !== "true" &&
    !reviewStation(f, m.channel) &&
    channels(f, a, true).some(
      (c) => c.path === m.channel && matches(c.filter, m),
    )
  );
}

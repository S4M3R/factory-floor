import { connect, newId, type Channel, type Factory } from "./factory";
import { summarize, type Snapshot, type Queue } from "./live";

export type Endpoint = {
  factory: Factory;
  channel: Channel;
  writes: boolean;
  watches: boolean;
};

// Sharing is structural. A second drawing may reference a queue before an
// agent is wired, so distinguish membership from a directed handoff.
export function sharedChannels(list: Factory[]) {
  const paths = new Map<string, Endpoint[]>();
  for (const factory of list) {
    const writes = new Set(
      factory.edges.filter((e) => e.kind !== "watches").map((e) => e.target),
    );
    const watches = new Set(
      factory.edges.filter((e) => e.kind === "watches").map((e) => e.source),
    );
    for (const channel of factory.nodes) {
      if (channel.type !== "channel") continue;
      const entries = paths.get(channel.path) ?? [];
      // A door represents a factory, even when its writers and watchers
      // connect to different placements of the same Board channel.
      const existing = entries.find((e) => e.factory.id === factory.id);
      const output = writes.has(channel.id);
      const input = watches.has(channel.id);
      if (existing) {
        if (!existing.writes && !existing.watches && (output || input))
          existing.channel = channel;
        existing.writes ||= output;
        existing.watches ||= input;
      } else {
        entries.push({ factory, channel, writes: output, watches: input });
      }
      paths.set(channel.path, entries);
    }
  }
  for (const [path, entries] of paths)
    if (entries.length < 2) paths.delete(path);
  return paths;
}

export function direction(endpoint: Endpoint, peers: Endpoint[]) {
  const others = peers.filter((e) => e !== endpoint);
  const out = endpoint.writes && others.some((e) => e.watches);
  const incoming = endpoint.watches && others.some((e) => e.writes);
  return out && incoming ? "both" : out ? "out" : incoming ? "in" : "shared";
}

export function addInput(f: Factory, path: string, agent?: string) {
  const existing = f.nodes.find((n) => n.type === "channel" && n.path === path);
  const target = f.nodes.find((n) => n.id === agent);
  const node: Channel = {
    id: newId(),
    type: "channel",
    path,
    x: Math.min(...f.nodes.map((n) => n.x), f.nodes[0]?.x ?? 300) - 300,
    y: target?.y ?? f.nodes[0]?.y ?? 0,
  };
  const next = existing ? f : { ...f, nodes: [...f.nodes, node] };
  return agent ? connect(next, existing?.id ?? node.id, agent) : next;
}

export function agentCount(f: Factory) {
  const agents = f.nodes.filter(
    (n) => n.type === "agent" && n.kind !== "person",
  );
  if (!agents.length) return;
  const type = agents.every((n) => n.type === "agent" && n.kind === "droid")
    ? "droid"
    : "agent";
  return agents.length + " " + type + (agents.length === 1 ? "" : "s");
}

export function overviewHealth(list: Factory[], snapshot: Snapshot) {
  const queues = new Map<string, Queue>();
  let worst: string | undefined;
  for (const f of list) {
    const report = summarize(f, snapshot);
    for (const n of f.nodes) {
      if (n.type !== "channel" || queues.has(n.path)) continue;
      const q = report.queues.get(n.id)!;
      queues.set(n.path, q);
      if (
        !q.inbox &&
        q.count &&
        (!worst || q.oldest > queues.get(worst)!.oldest)
      )
        worst = n.path;
    }
  }
  return { queues, worst };
}

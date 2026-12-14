import { direction, type Endpoint } from "../../lib/links";
import type { Factory } from "../../lib/factory";

// Alternate factory and channel columns. Keep standalone drawings together
// below the pipeline. A cycle gets a return wire instead of infinite ranks.
export function layout(list: Factory[], shared: Map<string, Endpoint[]>) {
  const incoming = new Map<string, Set<string>>();
  for (const [path, peers] of shared) {
    incoming.set(path, new Set());
    const origin = peers.find((e) => e.writes) ?? peers[0];
    for (const e of peers) {
      const id = e.factory.id;
      if (!incoming.has(id)) incoming.set(id, new Set());
      const dir = direction(e, peers);
      if (dir === "in" || (dir === "shared" && !e.writes && e !== origin))
        incoming.get(id)!.add(path);
      else incoming.get(path)!.add(id);
    }
  }
  const ranks = new Map<string, number>();
  while (incoming.size) {
    const entry =
      Array.from(incoming).find(([, parents]) =>
        [...parents].every((p) => ranks.has(p)),
      ) ?? incoming.entries().next().value!;
    const [id, parents] = entry;
    const rank = Math.max(
      id.includes("/") ? 1 : 0,
      ...[...parents].map((p) => (ranks.get(p) ?? -1) + 1),
    );
    ranks.set(id, rank);
    incoming.delete(id);
  }
  const positions = new Map<string, { x: number; y: number }>();
  const columns = new Map<number, number>();
  for (const [id, rank] of ranks) {
    const row = columns.get(rank) ?? 0;
    positions.set(id, { x: rank * 364, y: row * 340 });
    columns.set(rank, row + 1);
  }
  const offset = Math.max(0, ...columns.values()) * 340;
  list
    .filter((f) => !positions.has(f.id))
    .forEach((f, i) => {
      positions.set(f.id, {
        x: (i % 3) * 470,
        y: offset + Math.floor(i / 3) * 340,
      });
    });
  return positions;
}

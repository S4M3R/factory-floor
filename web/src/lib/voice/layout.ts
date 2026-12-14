import type { Factory } from "../factory";

// Rank stations by upstream dependencies. Break cycles in drawing order
// without modifying any wires. Align parallel branches in separate lanes.
export function arrange(
  f: Factory,
  direction: "horizontal" | "vertical" | "grid",
) {
  const stations = f.nodes
    .filter((n) => n.type === "agent" || n.type === "channel")
    .sort((a, b) => a.x - b.x || a.y - b.y);
  if (!stations.length) return f;
  const remaining = new Set(stations.map((n) => n.id));
  const columns: string[][] = [];
  const width = Math.ceil(Math.sqrt(stations.length));
  while (remaining.size) {
    const blocked = new Set(
      f.edges.filter((e) => remaining.has(e.source)).map((e) => e.target),
    );
    const candidates = [...remaining];
    const column =
      direction === "grid"
        ? candidates.slice(0, width)
        : candidates.filter((id) => !blocked.has(id));
    if (!column.length) column.push(candidates[0]);
    columns.push(column);
    column.forEach((id) => remaining.delete(id));
  }
  const left = Math.min(...stations.map((n) => n.x));
  const top = Math.min(...stations.map((n) => n.y));
  const height = Math.max(...columns.map((c) => c.length));
  const positions = new Map<string, { x: number; y: number }>();
  columns.forEach((column, i) =>
    column.forEach((id, j) => {
      const lane = direction === "grid" ? j : j + (height - column.length) / 2;
      const [x, y] = direction === "horizontal" ? [i, lane] : [lane, i];
      positions.set(id, { x: left + x * 310, y: top + y * 256 });
    }),
  );
  return {
    ...f,
    nodes: f.nodes.map((n) => ({ ...n, ...positions.get(n.id) })),
  };
}

import {
  Handle,
  MarkerType,
  Position,
  type Node,
  type Edge,
} from "@xyflow/react";
import type { Factory } from "@/lib/factory";
import { agentCount, direction, sharedChannels } from "@/lib/links";

export type DoorNode = Node<
  {
    destination: Factory;
    path: string;
    side: Position;
    arrow: string;
  },
  "door"
>;

export function Door({ data }: { data: DoorNode["data"] }) {
  const count = agentCount(data.destination);
  return (
    <div className="door-pill">
      <Handle type="target" position={data.side} />
      <b>
        {data.arrow} {data.destination.name}
      </b>
      <span>{count && count + " · "}Click to open</span>
    </div>
  );
}

export function doors(f: Factory, others: Factory[]) {
  const shared = sharedChannels([f, ...others]);
  const nodes: DoorNode[] = [];
  const edges: Edge[] = [];
  const marker = {
    type: MarkerType.Arrow,
    color: "#ffb347",
    width: 9,
    height: 9,
  };
  for (const [path, peers] of shared) {
    const here = peers.find((e) => e.factory.id === f.id);
    if (!here) continue;
    for (const there of peers) {
      if (there === here) continue;
      const dir = direction(here, [here, there]);
      const left =
        dir === "in" ||
        (dir === "shared" && !here.writes && (there.writes || here.watches));
      const { x, y, id: source } = here.channel;
      const side = left ? Position.Right : Position.Left;
      const id = "door:" + there.factory.id + ":" + source;
      // Anchor just beyond the drawing, keeping the channel's row when free.
      const edge = left
        ? Math.min(...f.nodes.map((n) => n.x))
        : Math.max(...f.nodes.map((n) => n.x));
      const dx = left
        ? Math.min(edge - 190, x - 315)
        : Math.max(edge + 190, x + 315);
      let dy = y;
      while (
        nodes.some(
          (n) =>
            Math.abs(n.position.x - dx) < 250 &&
            Math.abs(n.position.y - dy) < 84,
        )
      )
        dy += 84;
      nodes.push({
        id,
        type: "door",
        position: { x: dx, y: dy },
        draggable: false,
        ariaLabel: "Open " + there.factory.name + " at " + path,
        data: {
          destination: there.factory,
          path,
          side,
          arrow: { out: "→", in: "←", both: "↔", shared: "◇" }[dir],
        },
      });
      edges.push({
        id,
        source,
        target: id,
        sourceHandle: left ? "left" : "right",
        markerStart: dir === "in" || dir === "both" ? marker : undefined,
        markerEnd: dir === "out" || dir === "both" ? marker : undefined,
        style: {
          stroke: "var(--orange)",
          strokeWidth: 2,
          strokeDasharray: dir === "shared" ? "5 4" : undefined,
        },
        selectable: false,
        focusable: false,
      });
    }
  }
  return { nodes, edges };
}

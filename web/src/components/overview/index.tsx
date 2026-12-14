import { useEffect, useRef, useState } from "react";
import {
  ReactFlow,
  useReactFlow,
  useViewport,
  Handle,
  Position,
  MarkerType,
  type Node,
  type Edge,
  type EdgeProps,
  getBezierPath,
  BaseEdge,
} from "@xyflow/react";
import {
  ArrowLeft,
  Layers,
  Minus,
  Plus,
  Scan,
  TriangleAlert,
} from "lucide-react";
import type { Factory } from "@/lib/factory";
import {
  agentCount,
  sharedChannels,
  overviewHealth,
  direction,
} from "@/lib/links";
import { elapsed } from "@/lib/live";
import { QueueFace } from "../channel";
import { Miniature } from "./miniature";
import { layout } from "./layout";
import type { useBoard } from "../use-board";
import "./overview.css";

type Tile = Node<{ body: React.ReactNode }, "tile">;
type Link = Edge<{ moving: boolean; shared: boolean }, "link">;
function Block({ data }: { data: Tile["data"] }) {
  return (
    <>
      <Handle type="target" position={Position.Left} />
      {data.body}
      <Handle type="source" position={Position.Right} />
    </>
  );
}
function Arrow(props: EdgeProps<Link>) {
  const [path] = getBezierPath(props);
  return (
    <>
      <BaseEdge
        path={path}
        markerEnd={props.markerEnd}
        markerStart={props.markerStart}
        style={{
          stroke: "var(--orange)",
          strokeWidth: 2,
          strokeDasharray: props.data?.shared ? "4 5" : undefined,
        }}
      />
      {props.data?.moving && (
        <circle r={5} fill="var(--orange)">
          <animateMotion path={path} dur="2.8s" repeatCount="indefinite" />
        </circle>
      )}
    </>
  );
}
const nodeTypes = { tile: Block },
  edgeTypes = { link: Arrow };
const fitOptions = { padding: "6%", maxZoom: 1.3 } as const;
const marker = {
  type: MarkerType.Arrow,
  color: "#ffb347",
  width: 8,
  height: 8,
  strokeWidth: 2,
};

export function Overview({
  board,
  list,
  current,
  open,
  offline,
}: {
  board: ReturnType<typeof useBoard>;
  list: Factory[];
  current: Factory;
  open: (f: Factory, path?: string) => void;
  offline: boolean;
}) {
  const { snapshot, signal } = board;
  const shared = sharedChannels(list);
  const { queues, worst } = overviewHealth(list, snapshot);
  const positions = layout(list, shared);
  const flow = useReactFlow();
  const { zoom, x, y } = useViewport();
  const surface = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const resize = new ResizeObserver(() => flow.fitView(fitOptions));
    resize.observe(surface.current!);
    return () => resize.disconnect();
  }, [flow]);
  const [sizes, setSizes] = useState<Record<string, Tile["measured"]>>({});
  const nodes: Tile[] = [];
  const edges: Link[] = [];
  const sharedPaths = new Set(shared.keys());
  const alert = worst && (
    <span className="longest">
      <TriangleAlert size={14} /> Bottleneck · #{worst.split("/").at(-1)} ·{" "}
      {elapsed(queues.get(worst)!.oldest)}
    </span>
  );
  for (const f of list) {
    const internal = [
      ...new Set(
        f.nodes.flatMap((n) =>
          n.type === "channel" && !shared.has(n.path) ? [n.path] : [],
        ),
      ),
    ];
    const hot = !!worst && internal.includes(worst);
    const waiting = internal.reduce((sum, p) => sum + queues.get(p)!.count, 0);
    const done = internal.reduce((sum, p) => sum + queues.get(p)!.doneToday, 0);
    const stats = [
      agentCount(f),
      waiting ? waiting + " waiting" : done ? done + " done today" : undefined,
    ].filter(Boolean);
    nodes.push({
      id: f.id,
      type: "tile",
      position: positions.get(f.id)!,
      data: {
        body: (
          <button
            className={"drawing" + (hot ? " slow" : "")}
            title={"Open " + f.name}
            onDoubleClick={() => open(f)}
            onClick={(e) => {
              if (e.detail === 0) open(f);
            }}
          >
            <strong>{f.name}</strong>
            {stats.length > 0 && <span>{stats.join(" · ")}</span>}
            <Miniature
              avatars={snapshot.avatars}
              f={f}
              shared={sharedPaths}
              queues={queues}
              worst={worst}
            />
            {hot && alert}
          </button>
        ),
      },
    });
  }
  for (const [path, peers] of shared) {
    const queue = queues.get(path)!;
    const destination = peers.find((e) => e.watches) ?? peers[0];
    nodes.push({
      id: path,
      type: "tile",
      position: positions.get(path)!,
      data: {
        body: (
          <button
            className={
              "part channel bridge" + (!queue.active.length ? " quiet" : "")
            }
            title={path}
            onClick={() => open(destination.factory, path)}
          >
            {snapshot.now ? (
              <QueueFace name={path} queue={queue} hot={worst === path} />
            ) : (
              <span>Reading #{path.split("/").at(-1)}…</span>
            )}
            <span className="shared-caption">Shared Board channel</span>
            {worst === path && alert}
          </button>
        ),
      },
    });
    for (const peer of peers) {
      const dir = direction(peer, peers);
      const input =
        dir === "in" ||
        (dir === "shared" &&
          positions.get(peer.factory.id)!.x > positions.get(path)!.x);
      edges.push({
        id: peer.factory.id + ":" + path,
        type: "link",
        source: input ? path : peer.factory.id,
        target: input ? peer.factory.id : path,
        markerEnd: dir === "shared" ? undefined : marker,
        markerStart: dir === "both" ? marker : undefined,
        data: {
          shared: dir === "shared",
          moving:
            dir !== "shared" &&
            queue.active.some((t) =>
              ["ready", "claimed", "ping"].includes(t.state),
            ),
        },
      });
    }
  }
  return (
    <main className="workspace">
      <div className="board overview">
        <div
          className="paper"
          style={{
            backgroundSize: [20, 20, 100, 100]
              .map((s) => s * zoom + "px " + s * zoom + "px")
              .join(),
            backgroundPosition: x + "px " + y + "px",
          }}
        />
        <div className="topbar">
          <div className="panel flex items-center p-1">
            <button
              onClick={() => open(current)}
              title={"Back to " + current.name}
            >
              <ArrowLeft />
            </button>
            <b className="flex items-center gap-2 px-3">
              <Layers size={17} /> All factories
            </b>
          </div>
          <span className="overview-status">
            {offline
              ? "Local Board"
              : signal === "Live"
                ? "● Live on Board"
                : signal}
          </span>
        </div>
        <div ref={surface} className="surface">
          <ReactFlow<Tile, Link>
            nodes={nodes.map((n) => ({ ...n, measured: sizes[n.id] }))}
            onNodesChange={(changes) => {
              const dimensions: typeof sizes = {};
              for (const c of changes)
                if (c.type === "dimensions" && c.dimensions)
                  dimensions[c.id] = c.dimensions;
              if (Object.keys(dimensions).length)
                setSizes((prev) => ({ ...prev, ...dimensions }));
            }}
            edges={edges}
            nodeTypes={nodeTypes}
            edgeTypes={edgeTypes}
            nodeOrigin={[0.5, 0.5]}
            nodesDraggable={false}
            nodesConnectable={false}
            elementsSelectable={false}
            zoomOnDoubleClick={false}
            minZoom={0.12}
            maxZoom={2}
            fitView
            fitViewOptions={fitOptions}
          />
        </div>
        <div className="overview-hint">Double-click a factory to go inside</div>
        <div className="zoom panel flex items-center">
          <button title="Zoom out" onClick={() => flow.zoomOut()}>
            <Minus />
          </button>
          <button title="Actual size" onClick={() => flow.zoomTo(1)}>
            {Math.round(zoom * 100)}%
          </button>
          <button title="Zoom in" onClick={() => flow.zoomIn()}>
            <Plus />
          </button>
          <button
            title="Fit all factories"
            onClick={() => flow.fitView(fitOptions)}
          >
            <Scan />
          </button>
        </div>
      </div>
    </main>
  );
}

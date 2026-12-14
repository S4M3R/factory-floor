import { useRuntime } from "./runtime";
import { eligibleInput } from "@/lib/schedule";
import { profileAvatar } from "@/lib/personal";
import { pendingReviews } from "./person-review";
import { useState, useRef, useEffect, type PointerEvent } from "react";
import {
  ReactFlow,
  useReactFlow,
  useViewport,
  ConnectionMode,
  MarkerType,
  type Edge,
  type XYPosition,
} from "@xyflow/react";
import {
  Part,
  WirePath,
  ports,
  stroke,
  bounds,
  type PartNode,
  type WireEdge,
} from "./parts";
import {
  displayName,
  wireKind,
  newId,
  type Factory,
  type Agent,
  type Station,
  type Point,
} from "@/lib/factory";
import { presence, summarize, type Snapshot } from "@/lib/live";
import { Plus, Minus, Scan } from "lucide-react";

import { Door, doors, type DoorNode } from "./overview/doors";
import type { LinkRequest } from "./overview/connect";

const padding = { x: "5%", top: "4%", bottom: "10%" } as const;
function framing(focus?: string, doorId?: string) {
  return {
    padding,
    maxZoom: 1.55,
    nodes: focus
      ? [{ id: focus }, ...(doorId ? [{ id: doorId }] : [])]
      : undefined,
  };
}
const nodeTypes = { part: Part, door: Door },
  edgeTypes = { wire: WirePath };
export type Mode =
  | "select"
  | "pan"
  | "agent"
  | "channel"
  | "wire"
  | "note"
  | "text"
  | "pen"
  | "comment";
type Props = {
  notify: (message: string) => void;
  runGuest?: (agent: Agent) => void;
  playUnavailable?: string;
  f: Factory;
  others: Factory[];
  open: (f?: Factory, path?: string) => void;
  share: (request: LinkRequest) => void;
  snapshot: Snapshot;
  selected?: string;
  focus?: string;
  mode: Mode;
  highlight?: Set<string>;
  locked: boolean;
  layer: React.ReactNode;
  inspect: (id?: string, tool?: number, task?: string) => void;
  writing?: string;
  write: (id: string, text: string) => void;
  finishWriting: (id: string) => void;
  beginWriting: (id: string) => void;
  place: (position: XYPosition, tool?: Mode) => void;
  wire: (a: string, b: string) => void;
  drawing: (value: boolean) => void;
  draw: (s: Station) => void;
  move: (id: string, p: XYPosition) => void;
};
export function Canvas({
  notify,
  runGuest,
  playUnavailable,
  f,
  others,
  open,
  share,
  snapshot,
  selected,
  focus,
  mode,
  highlight,
  locked,
  layer,
  inspect,
  place,
  writing,
  write,
  finishWriting,
  beginWriting,
  wire,
  drawing,
  draw,
  move,
}: Props) {
  const { track, executions } = useRuntime();
  const [playing, setPlaying] = useState<Set<string>>(() => new Set());
  async function play(a: Agent) {
    if (playing.has(a.id)) return;
    setPlaying((old) => new Set(old).add(a.id));
    inspect(a.id);
    const title = a.schedule?.task?.split("\n")[0] || a.name;
    const attempt = { title, logs: [], updatedAt: new Date().toISOString() };
    track(a.id, { ...attempt, step: "Requesting run" });
    function failed(error: string) {
      track(a.id, {
        ...attempt,
        step: "Failed to queue",
        error,
        finishedAt: new Date().toISOString(),
      });
      notify(error);
    }
    try {
      const res = await fetch("/api/runtime", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "play",
          factory: f.id,
          revision: f.revision,
          agent: a.id,
          requestId: newId(),
        }),
      });
      if (res.status === 403)
        return failed("Run agents from the deployed factory.");
      const result = await res.json();
      if (!res.ok) return failed(result.error || "Could not start agent");
      track(a.id, { ...attempt, taskId: result.task, step: "Queued" });
      notify(a.name + " · Run queued");
    } catch {
      failed("Could not confirm pickup. Check Board before retrying.");
    } finally {
      setPlaying((old) => {
        const next = new Set(old);
        next.delete(a.id);
        return next;
      });
    }
  }
  const flow = useReactFlow();
  const { zoom, x, y } = useViewport();
  const surface = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState<{ id: string; position: XYPosition }>();
  const [sizes, setSizes] = useState<Record<string, PartNode["measured"]>>({});
  const [points, setPoints] = useState<Point[]>([]);
  const { queues, bottleneck } = summarize(f, snapshot);
  const stations = f.nodes.map((n) =>
    n.id === drag?.id ? { ...n, ...drag.position } : n,
  );
  const nodes: PartNode[] = stations.map((n) => ({
    id: n.id,
    type: "part",
    className: highlight?.has(n.id) ? "orb-added" : undefined,
    measured: sizes[n.id],
    origin: "anchored" in n && n.anchored ? [0, 0] : undefined,
    position: { x: n.x, y: n.y },
    ariaLabel: displayName(n),
    data: {
      n,
      queue: queues.get(n.id),
      execution: executions[n.id],
      now: snapshot.now,
      ...(n.type === "agent" && n.schedule
        ? {
            play: () => (runGuest ? runGuest(n) : void play(n)),
            playing: playing.has(n.id),
            playUnavailable:
              playUnavailable ||
              (locked
                ? "Finish editing before running"
                : !runGuest && !eligibleInput(f, n)
                  ? "Check this agent’s schedule input"
                  : undefined),
          }
        : {}),
      review:
        n.type === "agent" && n.kind === "person"
          ? pendingReviews(f, n.id, queues)
          : undefined,
      openQueue: (id) => inspect(id),
      hot: bottleneck === n.id,
      active: selected === n.id,
      writing: writing === n.id,
      write: (text) => write(n.id, text),
      finishWriting: () => finishWriting(n.id),
      report: presence(n, snapshot),
      avatar:
        n.type === "agent" ? profileAvatar(n, snapshot.avatars) : undefined,
      ghost: false,
      selectTool: (i) => inspect(n.id, i),
    },
  }));
  const edges: WireEdge[] = f.edges.map((e) => {
    const a = stations.find((n) => n.id === e.source)!,
      b = stations.find((n) => n.id === e.target)!;
    const chan = a.type === "channel" ? a : b;
    const tasks = queues.get(chan.id)?.tasks;
    const task = tasks?.find((t) =>
      ["ready", "claimed", "ping"].includes(t.state),
    );
    return {
      ...e,
      type: "wire",
      className: highlight?.has(e.id) ? "orb-added" : undefined,
      ...ports(a, b),
      ariaLabel: e.kind,
      markerEnd: {
        type: MarkerType.Arrow,
        color: "#e8f1ff",
        width: 8,
        height: 8,
        strokeWidth: 1.8,
      },
      data: {
        active: e.id === selected,
        ghost: false,
        moving: !!task,
        onTask: () => inspect(chan.id, undefined, task?.id),
      },
    };
  });
  const portals = doors({ ...f, nodes: stations }, others);
  for (const node of portals.nodes) node.measured = sizes[node.id];
  const doorId = portals.edges.find((e) => e.source === focus)?.target;
  const fit = () => flow.fitView({ padding, maxZoom: 1.55, duration: 250 });
  useEffect(() => {
    const observer = new ResizeObserver(() => {
      flow.fitView(framing(focus, doorId));
    });
    if (surface.current) observer.observe(surface.current);
    return () => observer.disconnect();
  }, [flow, focus, doorId]);
  function penPoint(e: PointerEvent): Point {
    const p = flow.screenToFlowPosition({ x: e.clientX, y: e.clientY });
    return [Math.round(p.x), Math.round(p.y)];
  }
  function finish() {
    drawing(false);
    if (points.length) {
      const box = bounds(points);
      const x = box.x + box.width / 2,
        y = box.y + box.height / 2;
      draw({
        type: "doodle",
        id: newId(),
        x,
        y,
        points: points.map(([px, py]) => [px - x, py - y]),
      });
      setPoints([]);
    }
  }

  const placing = ["channel", "agent", "note", "text"].includes(mode);
  return (
    <>
      <div
        className="paper"
        style={{
          backgroundSize: `${zoom * 20}px ${zoom * 20}px,${zoom * 20}px ${zoom * 20}px,${zoom * 100}px ${zoom * 100}px,${zoom * 100}px ${zoom * 100}px`,
          backgroundPosition: `${x}px ${y}px`,
        }}
      />
      <div
        ref={surface}
        className={"surface mode-" + mode + (placing ? " placing" : "")}
      >
        <ReactFlow<PartNode | DoorNode, WireEdge | Edge>
          nodes={[...nodes, ...portals.nodes]}
          edges={[...edges, ...portals.edges]}
          nodeTypes={nodeTypes}
          edgeTypes={edgeTypes}
          nodeOrigin={[0.5, 0.5]}
          zoomOnDoubleClick={false}
          fitView
          fitViewOptions={framing(focus, doorId)}
          onMoveEnd={(event, view) => {
            if (event?.type === "wheel" && view.zoom <= 0.2 && !locked) open();
          }}
          minZoom={0.15}
          maxZoom={3}
          attributionPosition="bottom-right"
          nodesDraggable={mode === "select" && !locked}
          nodesConnectable={!locked && ["wire", "select"].includes(mode)}
          connectionMode={ConnectionMode.Loose}
          connectionRadius={30}
          deleteKeyCode={null}
          elementsSelectable={false}
          onNodesChange={(changes) => {
            const dimensions: typeof sizes = {};
            for (const c of changes)
              if (c.type === "dimensions" && c.dimensions)
                dimensions[c.id] = c.dimensions;
            if (Object.keys(dimensions).length)
              setSizes((old) => ({ ...old, ...dimensions }));
          }}
          onNodeDrag={(_, n) => setDrag({ id: n.id, position: n.position })}
          onNodeDragStop={(_, n) => {
            setDrag(undefined);
            move(n.id, n.position);
          }}
          onPaneClick={(e) => {
            if (locked) return;
            if (mode === "select" && e.detail === 2)
              place(
                flow.screenToFlowPosition({ x: e.clientX, y: e.clientY }),
                "text",
              );
            else if (placing)
              place(flow.screenToFlowPosition({ x: e.clientX, y: e.clientY }));
            else inspect();
          }}
          onNodeClick={(_, n) => {
            if (n.type === "door") {
              if (!locked) open(n.data.destination, n.data.path);
              return;
            }
            if (mode === "select" && !locked && "text" in n.data.n)
              beginWriting(n.id);
            else if (mode !== "pan" && !locked) inspect(n.id);
          }}
          onEdgeClick={(_, e) => {
            if (!locked && e.type === "wire") inspect(e.id);
          }}
          onConnect={({ source, target }) => {
            const door = portals.nodes.find((n) => n.id === target);
            const channel = stations.find((n) => n.id === source);
            if (door && channel?.type === "channel")
              share({ path: channel.path, target: door.data.destination.id });
            else wire(source, target);
          }}
          isValidConnection={({ source, target }) =>
            (target.startsWith("door:") &&
              stations.some((n) => n.id === source && n.type === "channel")) ||
            !!wireKind(
              stations.find((n) => n.id === source),
              stations.find((n) => n.id === target),
            )
          }
        />
        {(mode === "text" || mode === "note") && (
          <div
            className="write-layer"
            onClick={(e) =>
              place(flow.screenToFlowPosition({ x: e.clientX, y: e.clientY }))
            }
          />
        )}
        {mode === "pen" && (
          <svg
            className="sketch"
            onPointerDown={(e) => {
              if (locked) return;
              drawing(true);
              e.currentTarget.setPointerCapture(e.pointerId);
              setPoints([penPoint(e)]);
            }}
            onPointerMove={(e) => {
              if (
                e.currentTarget.hasPointerCapture(e.pointerId) &&
                points.length < 10000
              ) {
                const p = penPoint(e);
                setPoints((old) => [...old, p]);
              }
            }}
            onPointerUp={finish}
            onPointerCancel={finish}
            onLostPointerCapture={() => drawing(false)}
          >
            {points.length > 0 && (
              <path
                transform={`translate(${x} ${y}) scale(${zoom})`}
                d={stroke(points)}
                fill="white"
              />
            )}
          </svg>
        )}
        {layer}
        {!nodes.length && mode === "select" && (
          <div className="empty">Start with a channel or an agent ↑</div>
        )}
      </div>
      <div className="zoom panel flex items-center">
        <button
          title="Zoom out"
          onClick={() => (zoom <= 0.3 && !locked ? open() : flow.zoomOut())}
        >
          <Minus />
        </button>
        <button title="Actual size" onClick={() => flow.zoomTo(1)}>
          {Math.round(zoom * 100)}%
        </button>
        <button title="Zoom in" onClick={() => flow.zoomIn()}>
          <Plus />
        </button>
        <button title="Fit drawing" onClick={fit}>
          <Scan />
        </button>
      </div>
    </>
  );
}

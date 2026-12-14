import { Badges } from "./mcp";
import { QueueFace } from "./channel";
import {
  BaseEdge,
  Handle,
  Position,
  getBezierPath,
  type Edge,
  type EdgeProps,
  type Node,
} from "@xyflow/react";
import { Clock3, LoaderCircle, Play, TriangleAlert } from "lucide-react";
import { nextRun } from "@/lib/schedule";
import { getStroke } from "perfect-freehand";
import {
  isPersonal,
  displayName,
  types,
  type Agent,
  type Station,
  type Point,
} from "@/lib/factory";
import type { Presence, Queue } from "@/lib/live";

export function Logo({
  agent,
  avatar,
  size = 38,
}: {
  agent: Agent;
  avatar?: string;
  size?: number;
}) {
  const logo = types[agent.kind].logo;
  const picture =
    agent.kind === "person"
      ? agent.picture
      : isPersonal(agent.kind)
        ? (agent.picture ?? avatar)
        : (avatar ?? agent.picture);
  const own = picture && picture !== "/logos/" + logo;
  const initials = agent.initials || agent.name.slice(0, 2).toUpperCase();
  return (
    <span
      className={"logo " + agent.kind + (own ? " personal" : "")}
      style={{
        width: size,
        height: size,
        fontSize: size * 0.43,
        backgroundImage: logo ? `url(/logos/${logo})` : undefined,
      }}
    >
      {agent.kind === "person" && !own && initials}
      {own && (
        <span
          className="avatar"
          style={{ backgroundImage: `url(${JSON.stringify(picture)})` }}
        />
      )}
      {own && logo && size >= 32 && (
        <i
          className="type-badge"
          style={{ backgroundImage: `url(/logos/${logo})` }}
        />
      )}
    </span>
  );
}
export function stroke(points: Point[]) {
  const outline = getStroke(points, {
    size: 3.3,
    thinning: 0.38,
    streamline: 0.32,
    smoothing: 0.6,
    last: true,
  });
  return (
    "M" +
    outline.map(([x, y]) => x.toFixed(1) + "," + y.toFixed(1)).join("L") +
    "Z"
  );
}
export function bounds(points: Point[]) {
  const xs = points.map((p) => p[0]),
    ys = points.map((p) => p[1]);
  const x = Math.min(...xs) - 4,
    y = Math.min(...ys) - 4;
  return {
    x,
    y,
    width: Math.max(...xs) - x + 4,
    height: Math.max(...ys) - y + 4,
  };
}

type PartData = {
  n: Station;
  active: boolean;
  ghost: boolean;
  queue?: Queue;
  review?: { count: number; channel: string };
  openQueue: (id: string) => void;
  hot: boolean;
  report?: Presence;
  execution?: import("@/lib/live").SandboxRun;
  now?: number;
  play?: () => void;
  playing?: boolean;
  playUnavailable?: string;
  avatar?: string;
  writing: boolean;
  write: (text: string) => void;
  finishWriting: () => void;
  selectTool: (index: number) => void;
};
export type PartNode = Node<PartData, "part">;
function scheduleLabel(cron: string) {
  const time = cron.match(/^(\d+) (\d+) \* \* (\*|1-5|[0-6])$/);
  if (time) {
    const [, minute, hour, day] = time;
    const when =
      day === "*"
        ? "Daily"
        : day === "1-5"
          ? "Weekdays"
          : ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][Number(day)];
    return when + " " + hour.padStart(2, "0") + ":" + minute.padStart(2, "0");
  }
  if (cron === "0 * * * *") return "Hourly";
  if (cron === "* * * * *") return "Every minute";
  const interval = cron.match(/^\*\/(\d+) \* \* \* \*$/);
  return interval ? "Every " + interval[1] + " min" : cron;
}

function ScheduleBadge({
  name,
  schedule,
  data,
}: {
  name: string;
  schedule: NonNullable<Agent["schedule"]>;
  data: PartData;
}) {
  const { enabled, cron, timezone } = schedule;
  const { playing, play, playUnavailable } = data;
  const label = scheduleLabel(cron);
  const action = playing
    ? "Starting " + name
    : playUnavailable || "Run " + name + " once";
  function describe() {
    const next = enabled && nextRun(cron, timezone);
    const status = next
      ? "Next run · " +
        next.toLocaleString("en-US", {
          timeZone: timezone,
          weekday: "short",
          month: "short",
          day: "numeric",
          hour: "numeric",
          minute: "2-digit",
        })
      : enabled
        ? "Invalid schedule"
        : "Paused";
    return [status, timezone, cron].join("\n");
  }
  return (
    <div className={"disc-schedule" + (enabled ? "" : " paused")}>
      <span
        title={timezone + " · " + cron}
        onPointerEnter={(e) => {
          e.currentTarget.title = describe();
        }}
      >
        <Clock3 aria-hidden />
        <b>{enabled ? label : "Paused"}</b>
      </span>
      <button
        type="button"
        className="nodrag nopan"
        disabled={playing || !play || !!playUnavailable}
        aria-label={"Run " + name + " once"}
        aria-busy={!!playing}
        title={action}
        onPointerDown={(e) => e.stopPropagation()}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.stopPropagation();
            if (e.repeat) e.preventDefault();
          }
        }}
        onClick={(e) => {
          e.stopPropagation();
          if (e.detail < 2) play?.();
        }}
      >
        {playing ? (
          <LoaderCircle className="animate-spin" aria-hidden />
        ) : (
          <Play fill="currentColor" aria-hidden />
        )}
      </button>
    </div>
  );
}
export function Part({ data }: { data: PartData }) {
  const execution = data.execution;
  const stale =
    execution?.updatedAt &&
    (data.now ?? 0) - Date.parse(execution.updatedAt) > 90000;
  const phase =
    execution &&
    (execution.error || execution.step.startsWith("Failed")
      ? "Failed"
      : execution.finishedAt
        ? execution.step
        : stale
          ? "Last run"
          : execution.step === "Queued"
            ? "Queued"
            : execution.step === "Requesting run"
              ? "Starting"
              : "Running");
  const { n, active, ghost, queue, hot, report, avatar, selectTool } = data;
  const className =
    "part " + n.type + (active ? " chosen" : "") + (ghost ? " ghost" : "");
  if (n.type === "doodle") {
    const { x, y, width, height } = bounds(n.points);
    return (
      <svg
        className={className}
        width={width}
        height={height}
        viewBox={`${x} ${y} ${width} ${height}`}
      >
        <path fill="white" d={stroke(n.points)} />
      </svg>
    );
  }
  if (n.type === "note" || n.type === "text") {
    return (
      <div className={className + (data.writing ? " writing" : "")}>
        <div className="handwriting">
          {n.text + "\u200b"}
          {data.writing && (
            <textarea
              autoFocus
              className="nodrag nopan nowheel"
              aria-label={n.type === "note" ? "Sticky note" : "Canvas text"}
              value={n.text}
              maxLength={800}
              onChange={(e) => data.write(e.target.value)}
              onClick={(e) => e.stopPropagation()}
              onKeyDown={(e) => {
                e.stopPropagation();
                if (e.nativeEvent.isComposing) return;
                if (
                  e.key === "Escape" ||
                  ((e.metaKey || e.ctrlKey) && ["Enter", "s"].includes(e.key))
                ) {
                  e.preventDefault();
                  e.currentTarget.blur();
                }
              }}
              onBlur={data.finishWriting}
            />
          )}
        </div>
      </div>
    );
  }
  const online = report && ["watching", "working"].includes(report.state);
  return (
    <div
      className={
        className +
        (queue?.active.length === 0 ? " quiet" : "") +
        (queue?.waitingForYou ? " needs-you" : "")
      }
    >
      {n.type === "agent" && (
        <>
          <svg className="disc" viewBox="0 0 68 68">
            <circle
              cx="34"
              cy="34"
              r="33"
              stroke="currentColor"
              strokeWidth={types[n.kind].width}
              fill="var(--fill)"
              strokeDasharray={types[n.kind].dash}
            />
            {n.kind === "eve" && (
              <circle
                cx="34"
                cy="34"
                r="29"
                stroke="currentColor"
                fill="none"
              />
            )}
            {online && (
              <circle
                className="ring"
                cx="34"
                cy="34"
                r="39"
                stroke="var(--green)"
                fill="none"
                strokeWidth="1.8"
                strokeDasharray="2 6"
              />
            )}
          </svg>
          <Logo agent={n} avatar={avatar} />
          {n.schedule &&
            !isPersonal(n.kind) &&
            n.kind !== "person" &&
            n.operation !== "monitor" && (
              <ScheduleBadge name={n.name} schedule={n.schedule} data={data} />
            )}
          {data.review && (
            <button
              className="review-badge nodrag nopan"
              onClick={(e) => {
                e.stopPropagation();
                data.openQueue(data.review!.channel);
              }}
            >
              Review {data.review.count} →
            </button>
          )}
          <div className={"caption" + (n.below ? " below" : "")}>
            <strong>{n.name}</strong>
            <span>
              {phase && execution && (
                <b
                  className="disc-run"
                  title={execution.error || execution.step}
                  data-phase={phase}
                >
                  {phase} ·{" "}
                </b>
              )}
              {types[n.kind].label}{" "}
              {n.kind !== "person" && (
                <em
                  title={
                    report?.state === "connected" && report.at
                      ? "Last seen " + new Date(report.at).toLocaleString()
                      : undefined
                  }
                  className={
                    report?.state ??
                    (isPersonal(n.kind) ? "waiting" : undefined)
                  }
                >
                  ·{" "}
                  {report?.state === "watching"
                    ? "online"
                    : (report?.state ??
                      (isPersonal(n.kind) ? "waiting for Board" : "offline"))}
                </em>
              )}
            </span>
          </div>
          {!isPersonal(n.kind) && n.sandbox && (
            <button
              className="chip on-right sandbox-badge nodrag"
              onClick={(e) => {
                e.stopPropagation();
                selectTool(-1);
              }}
            >
              ▣ sandbox
            </button>
          )}
          {!isPersonal(n.kind) && n.tools.length > 0 && (
            <Badges tools={n.tools} states={report?.tools} open={selectTool} />
          )}
        </>
      )}
      {n.type === "channel" && (
        <>
          {queue && (
            <QueueFace
              playback
              name={displayName(n)}
              queue={queue}
              hot={hot}
              openReview={() => data.openQueue(n.id)}
            />
          )}
          {hot && (
            <>
              <svg
                className="halo"
                preserveAspectRatio="none"
                viewBox="0 0 266 232"
              >
                <ellipse
                  cx="133"
                  cy="116"
                  rx="130"
                  ry="113"
                  fill="none"
                  stroke="var(--orange)"
                  strokeWidth="3.2"
                  strokeDasharray="0.1 7.5"
                  strokeLinecap="round"
                />
              </svg>
              <span className="bottleneck">
                <TriangleAlert size={13} /> BOTTLENECK
              </span>
            </>
          )}
        </>
      )}
      {[Position.Left, Position.Top, Position.Right, Position.Bottom].map(
        (p) => (
          <Handle key={p} type="source" id={p} position={p} />
        ),
      )}
    </div>
  );
}
export type WireEdge = Edge<
  { moving: boolean; ghost: boolean; active: boolean; onTask?: () => void },
  "wire"
>;
export function WirePath(props: EdgeProps<WireEdge>) {
  const { data, markerEnd, id } = props;
  const [path] = getBezierPath({ ...props, curvature: 0.4 });
  return (
    <>
      <BaseEdge
        id={id}
        path={path}
        markerEnd={markerEnd}
        interactionWidth={20}
        style={{
          stroke: data?.active ? "var(--orange)" : "var(--ink)",
          strokeWidth: data?.active ? 2.6 : 1.55,
          strokeDasharray: "6 4",
          opacity: data?.ghost ? 0.5 : 1,
        }}
      />
      {data?.moving && (
        <circle
          className="task-dot"
          r="5.4"
          fill="var(--orange)"
          onClick={(e) => {
            e.stopPropagation();
            data.onTask?.();
          }}
        >
          <animateMotion
            dur="3.2s"
            begin={`-${(id.charCodeAt(id.length - 1) % 8) * 0.4}s`}
            repeatCount="indefinite"
            path={path}
          />
        </circle>
      )}
    </>
  );
}
export function ports(a: Station, b: Station) {
  const dx = b.x - a.x,
    dy = b.y - a.y;
  const horizontal = Math.abs(dx) > Math.abs(dy) * 1.15;
  return {
    sourceHandle: horizontal
      ? dx > 0
        ? "right"
        : "left"
      : dy > 0
        ? "bottom"
        : "top",
    targetHandle: horizontal
      ? dx > 0
        ? "left"
        : "right"
      : dy > 0
        ? "top"
        : "bottom",
  };
}

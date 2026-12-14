import { profileAvatar } from "@/lib/personal";
import { displayName, type Factory } from "@/lib/factory";
import type { Queue } from "@/lib/live";
import { Logo } from "../parts";
import { QueueFace } from "../channel";

export function Miniature({
  f,
  queues,
  avatars,
  shared,
  worst,
}: {
  f: Factory;
  avatars: Record<string, string>;
  queues: Map<string, Queue>;
  shared: Set<string>;
  worst?: string;
}) {
  const nodes = f.nodes.filter(
    (n) => n.type === "agent" || (n.type === "channel" && !shared.has(n.path)),
  );
  const xs = nodes.map((n) => n.x),
    ys = nodes.map((n) => n.y);
  // Preserve the drawing, with a little extra vertical space for short graphs.
  function project(value: number, values: number[], size: number, gap: number) {
    const span = Math.max(...values) - Math.min(...values);
    return (
      size / 2 +
      (value - Math.min(...values) - span / 2) *
        Math.min((size - gap) / span, 0.48)
    );
  }
  const coords = new Map(
    nodes.map((n) => [
      n.id,
      { x: project(n.x, xs, 364, 92), y: project(n.y, ys, 168, 56) },
    ]),
  );
  return (
    <div className="miniature">
      <svg width="364" height="168" aria-hidden>
        {f.edges.map((e) => {
          const a = coords.get(e.source),
            b = coords.get(e.target);
          if (!a || !b) return null;
          return (
            <line
              key={e.id}
              x1={a.x}
              y1={a.y}
              x2={b.x}
              y2={b.y}
              stroke="var(--soft)"
              strokeDasharray="4 3"
            />
          );
        })}
      </svg>
      {nodes.map((n) => {
        const { x, y } = coords.get(n.id)!;
        return (
          <div key={n.id} style={{ left: x, top: y }} title={displayName(n)}>
            {n.type === "channel" ? (
              <div
                className={
                  "part channel" + (worst === n.path ? " needs-you" : "")
                }
              >
                <QueueFace
                  name={displayName(n)}
                  queue={queues.get(n.path)!}
                  hot={worst === n.path}
                  compact
                />
              </div>
            ) : (
              n.type === "agent" && (
                <div className="mini-agent">
                  <Logo
                    agent={n}
                    avatar={profileAvatar(n, avatars)}
                    size={21}
                  />
                </div>
              )
            )}
          </div>
        );
      })}
    </div>
  );
}

import { useViewport, useReactFlow, type XYPosition } from "@xyflow/react";
import { ArrowUp, MousePointer2, Trash2, X } from "lucide-react";
import { useEffect, useState } from "react";
import { displayName, newId, type Factory } from "@/lib/factory";

export type Pin = NonNullable<Factory["comments"]>[number];
type Props = {
  f: Factory;
  placing: boolean;
  busy: boolean;
  cursor?: XYPosition;
  ring?: { id: string; label: string; time: number };
  chip?: XYPosition;
  make: () => void;
  remove: (id: string) => void;
  post: (pin: Pin) => void;
};
export function Layer({
  f,
  placing,
  busy,
  cursor,
  ring,
  chip,
  make,
  post,
  remove,
}: Props) {
  const { x, y, zoom } = useViewport();
  const flow = useReactFlow();
  const [draft, setDraft] = useState<Pin>();
  const [open, setOpen] = useState<string>();
  const pos = (p: XYPosition) => ({
    left: x + p.x * zoom,
    top: y + p.y * zoom,
  });
  const node = (id?: string) => f.nodes.find((n) => n.id === id);
  const target = node(ring?.id);
  const counts = new Map<string, number>();
  const pins = [...(f.comments ?? []), ...(placing && draft ? [draft] : [])];
  useEffect(() => {
    function escape(e: KeyboardEvent) {
      if (e.key === "Escape") {
        setDraft(undefined);
        setOpen(undefined);
      }
    }
    window.addEventListener("keydown", escape);
    return () => window.removeEventListener("keydown", escape);
  }, []);
  return (
    <div className="orb-layer">
      {placing && (
        <div
          className="pin-drop"
          onClick={(e) => {
            const p = flow.screenToFlowPosition({ x: e.clientX, y: e.clientY });
            const hit = document
              .elementsFromPoint(e.clientX, e.clientY)
              .find((el) => el.classList.contains("react-flow__node"));
            const pin = {
              ...p,
              nodeId: hit?.getAttribute("data-id") ?? undefined,
              id: newId(),
              text: "",
            };
            setDraft(pin);
            setOpen(pin.id);
          }}
        />
      )}
      {pins.map((pin, i) => {
        const anchor = node(pin.nodeId);
        const p = pos(anchor ?? pin);
        if (anchor) {
          p.left += (anchor.type === "channel" ? 100 : 32) * zoom;
          p.top -= 34 * zoom;
        }
        if (pin.nodeId) {
          const index = counts.get(pin.nodeId) ?? 0;
          counts.set(pin.nodeId, index + 1);
          p.top -= index * 34;
        }
        const editing = pin === draft;
        return (
          <div
            key={pin.id}
            className="orb-pin"
            style={{ ...p, zIndex: open === pin.id ? 2 : 1 }}
          >
            <button
              title={pin.text || "New comment"}
              aria-label={"Comment " + (i + 1)}
              onClick={() => setOpen(open === pin.id ? undefined : pin.id)}
            >
              {i + 1}
            </button>
            {pin.status && <small data-status={pin.status}>{pin.status}</small>}
            {open === pin.id && (
              <form
                className="pin-body"
                style={{
                  left: `clamp(${8 - p.left}px,36px,calc(100cqw - ${p.left + 250}px))`,
                  top: `clamp(${-50 - p.top}px,28px,calc(100dvh - ${p.top + 306}px))`,
                }}
                onSubmit={(e) => {
                  e.preventDefault();
                  const text = editing
                    ? String(
                        new FormData(e.currentTarget).get("comment"),
                      ).trim()
                    : pin.text;
                  if (!text || busy) return;
                  setDraft(undefined);
                  post({ ...pin, text });
                }}
              >
                <button
                  type="button"
                  title="Close comment"
                  onClick={() => {
                    setOpen(undefined);
                    setDraft(undefined);
                  }}
                >
                  <X />
                </button>
                {anchor && <strong>{displayName(anchor)}</strong>}
                {editing ? (
                  <>
                    <textarea
                      name="comment"
                      autoFocus
                      required
                      maxLength={800}
                      aria-label="Comment"
                      placeholder="Tell the agent what to change…"
                      onKeyDown={(e) => {
                        if (
                          e.key === "Enter" &&
                          !e.shiftKey &&
                          !e.nativeEvent.isComposing
                        ) {
                          e.preventDefault();
                          e.currentTarget.form?.requestSubmit();
                        }
                      }}
                    />
                    <button disabled={busy}>
                      Ask agent <ArrowUp />
                    </button>
                  </>
                ) : (
                  <>
                    <p>{pin.text}</p>
                    <button
                      type="button"
                      className="delete-comment"
                      disabled={busy}
                      onClick={() => {
                        setOpen(undefined);
                        remove(pin.id);
                      }}
                    >
                      <Trash2 size={13} /> Delete comment
                    </button>
                    {!busy &&
                      (pin.status === "retry" ||
                        pin.status === "picked up") && <button>Retry</button>}
                  </>
                )}
              </form>
            )}
          </div>
        );
      })}
      {target && ring && (
        <div
          key={ring.time}
          className="orb-ring"
          style={{
            ...pos(target),
            width: (target.type === "channel" ? 225 : 94) * zoom,
            height: 94 * zoom,
            borderRadius: target.type === "channel" ? 8 : "50%",
          }}
        >
          <b>{ring.label}</b>
        </div>
      )}
      {chip && !busy && !placing && (
        <button className="orb-chip" style={pos(chip)} onClick={make}>
          ✧ Make it real
        </button>
      )}
      <div
        className="orb-cursor"
        style={cursor ? { ...pos(cursor), opacity: 1 } : { opacity: 0 }}
      >
        <MousePointer2 />
        <b>AI</b>
      </div>
    </div>
  );
}

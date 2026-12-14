import { useState } from "react";
import { X } from "lucide-react";
import { emptyFactory, slug, type Factory } from "@/lib/factory";
import { addInput } from "@/lib/links";

export type LinkRequest = { path: string; target?: string };

export function ConnectFactory({
  request,
  list,
  source,
  close,
  open,
}: {
  request: LinkRequest;
  list: Factory[];
  source: Factory;
  close: () => void;
  open: (f: Factory, path: string) => void;
}) {
  const { path } = request;
  const others = list.filter((f) => f.id !== source.id && f.revision);
  const [id, target] = useState(request.target ?? others[0]?.id ?? "");
  const [name, rename] = useState("");
  const [agent, watch] = useState("");
  const [saving, busy] = useState(false);
  const [error, fail] = useState("");
  const destination =
    others.find((f) => f.id === id) ?? emptyFactory(name.trim());
  const placements = (f: Factory) =>
    new Set(
      f.nodes.flatMap((n) =>
        n.type === "channel" && n.path === path ? [n.id] : [],
      ),
    );
  const inputs = placements(destination);
  const existing = inputs.size > 0;
  const agents = destination.nodes.filter(
    (n) =>
      n.type === "agent" &&
      !destination.edges.some(
        (e) => inputs.has(e.source) && e.target === n.id,
      ),
  );
  const invalid = !id && (!slug(name) || list.some((f) => f.id === slug(name)));
  const outputs = placements(source);
  const writes = source.edges.some((e) => outputs.has(e.target));
  return (
    <div
      className="overlay"
      role="dialog"
      aria-label="Connect to another factory"
      onKeyDown={(e) => {
        if (!saving && e.key === "Escape") {
          e.stopPropagation();
          close();
        }
      }}
      onMouseDown={(e) => {
        if (!saving && e.target === e.currentTarget) close();
      }}
    >
      <form
        className="modal panel link-picker"
        onSubmit={async (e) => {
          e.preventDefault();
          if (saving || invalid) return;
          const next = addInput(destination, path, agent);
          if (next === destination) return open(destination, path);
          busy(true);
          try {
            const res = await fetch("/api/factories", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify(next),
            });
            const data = await res.json();
            if (!res.ok) throw Error(data.error);
            open(data, path);
          } catch (err) {
            fail(
              err instanceof Error ? err.message : "Could not save this input.",
            );
            busy(false);
          }
        }}
      >
        <header>
          Connect to another factory
          <button
            type="button"
            aria-label="Cancel connection"
            disabled={saving}
            onClick={close}
          >
            <X />
          </button>
        </header>
        <p>{path}</p>
        <fieldset disabled={saving}>
          <label>
            Destination
            <select
              autoFocus
              value={id}
              onChange={(e) => {
                target(e.target.value);
                watch("");
                fail("");
              }}
            >
              {others.map((f) => (
                <option value={f.id} key={f.id}>
                  {f.name}
                </option>
              ))}
              <option value="">+ New factory</option>
            </select>
          </label>
          {!id && (
            <label>
              Factory name
              <input
                autoFocus
                maxLength={70}
                value={name}
                onChange={(e) => rename(e.target.value)}
              />
            </label>
          )}
          {agents.length > 0 && (
            <label>
              Watch with
              <select value={agent} onChange={(e) => watch(e.target.value)}>
                <option value="">
                  {existing ? "Keep current wiring" : "Add input only"}
                </option>
                {agents.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.type === "agent" && a.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          {name && invalid && <p>Choose a unique factory name.</p>}
          {!writes && (
            <p>
              Wire an agent to write to this channel in {source.name} to start
              handing off work.
            </p>
          )}
          {!agent && !existing && (
            <p>
              Connect this input to an agent in the destination to start
              watching.
            </p>
          )}
          {error && <p role="alert">{error}</p>}
          <button disabled={invalid} className="primary">
            {saving
              ? "Saving…"
              : !id
                ? "Create with input"
                : agent
                  ? "Connect agent"
                  : existing
                    ? "Open shared input"
                    : "Share channel"}
          </button>
        </fieldset>
      </form>
    </div>
  );
}

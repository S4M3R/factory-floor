import { useGuest } from "@/lib/workspace";
import { useEffect, useState } from "react";
import { Settings } from "lucide-react";
import { sources, monidURL, zernioURL, type Agent } from "@/lib/factory";
import type { ToolStatus } from "@/lib/live";

type Spec = Agent["tools"][number];
type Info = {
  status: ToolStatus;
  tools: string[];
  icons?: string[];
  error?: string;
};
const cache = new Map<string, { at: number; request: Promise<Info> }>();
function inspect(key: string) {
  const old = cache.get(key);
  if (old && Date.now() - old.at < 30000) return old.request;
  const request = fetch("/api/mcp", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: key,
  })
    .then((r) => r.json())
    .catch(() => ({ status: "error", tools: [] }));
  if (cache.size >= 80) cache.delete(cache.keys().next().value!);
  cache.set(key, { at: Date.now(), request });
  return request;
}
function useInfo(spec: Spec) {
  const guest = useGuest();
  const key = JSON.stringify({
    name: spec.name,
    url: spec.url,
    auth: spec.auth,
  });
  const [info, set] = useState<{ key: string; value: Info }>();
  useEffect(() => {
    let active = true;
    if (guest || !spec.url) return;
    const refresh = () =>
      inspect(key).then((value) => {
        if (active) set({ key, value });
      });
    void refresh();
    const interval = setInterval(refresh, 60000);
    return () => {
      active = false;
      clearInterval(interval);
    };
  }, [key, spec.url, guest]);
  return key === info?.key ? info.value : undefined;
}
export function Led({ status }: { status?: ToolStatus }) {
  return (
    <span
      className={"led " + (status ?? "unverified").replace(" ", "-")}
      aria-label={status ?? "unverified"}
    />
  );
}
function ImageMark({ spec, info }: { spec: Spec; info?: Info }) {
  const [failed, skip] = useState<string[]>([]);
  const site =
    spec.url.startsWith("https://") &&
    info &&
    info.error !== "External MCP disabled"
      ? "/api/mcp/icon?url=" + encodeURIComponent(spec.url)
      : undefined;
  const src = [
    spec.icon,
    ...(info?.icons ?? []),
    sources.find((s) => s.url === spec.url)?.icon,
    site,
  ].find((v) => v && !failed.includes(v));
  if (!src) return <Settings size={17} aria-label="No logo" />;
  // Use a native image for untrusted icon data. Failed candidates fall through in order.
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      className="mcp-icon"
      src={src}
      referrerPolicy="no-referrer"
      alt={spec.name + " logo"}
      onError={() => skip((prev) => [...prev, src])}
    />
  );
}
export function McpLabel({ spec }: { spec: Spec }) {
  const info = useInfo(spec);
  return (
    <>
      <ImageMark spec={spec} info={info} />
      <b>{spec.name}</b>
      {spec.url === monidURL && <small>API</small>}
    </>
  );
}
export function ToolDetails({ spec }: { spec: Spec }) {
  const info = useInfo(spec);
  if (useGuest()) return <p>Sign in to connect this tool.</p>;
  const details = info?.error || info?.tools.join(", ");
  return (
    <p className="tools-list">
      <Led status={info?.status} /> {info?.status ?? "Discovering…"}
      {details && " · " + details}
      {spec.url === zernioURL && (
        <a
          className="block underline mt-2"
          href="/api/mcp/zernio"
          target="_blank"
          rel="noopener noreferrer"
        >
          Connect Zernio via Vercel
        </a>
      )}
    </p>
  );
}
function Badge({
  spec,
  status,
  open,
}: {
  spec: Spec;
  status?: ToolStatus;
  open: () => void;
}) {
  const info = useInfo(spec);
  const state = info?.status ?? status ?? "unverified";

  const label = [spec.name, state, spec.url === monidURL ? "API" : "MCP"].join(
    " · ",
  );
  return (
    <button
      className="mcp-badge nodrag nopan"
      aria-label={label}
      onClick={(e) => {
        e.stopPropagation();
        open();
      }}
    >
      <ImageMark spec={spec} info={info} />

      <Led status={state} />
      <span className="mcp-tip" role="tooltip">
        {label}
      </span>
    </button>
  );
}
export function Badges({
  tools,
  states,
  open,
}: {
  tools: Spec[];
  states?: Record<string, ToolStatus>;
  open: (i: number) => void;
}) {
  return (
    <div className="badges">
      {tools.slice(0, tools.length > 4 ? 3 : 4).map((spec, i) => (
        <Badge
          key={spec.name}
          spec={spec}
          status={states?.[spec.name]}
          open={() => open(i)}
        />
      ))}
      {tools.length > 4 && (
        <button
          title="More MCP servers"
          className="mcp-badge nodrag nopan"
          onClick={(e) => {
            e.stopPropagation();
            open(3);
          }}
        >
          +{tools.length - 3}
        </button>
      )}
    </div>
  );
}

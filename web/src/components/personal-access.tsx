import { useEffect, useState } from "react";
import { Copy } from "lucide-react";

type ResponseBody = { configured?: boolean; key?: string; error?: string };
async function request(
  factory: string,
  agent: string,
  action: string,
): Promise<ResponseBody> {
  try {
    return await (
      await fetch("/api/personal-access", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ factory, agent, action }),
      })
    ).json();
  } catch {
    return { error: "Cannot reach private storage." };
  }
}

function CopyValue({ label, value }: { label: string; value: string }) {
  const [message, set] = useState("");
  return (
    <div className="pa-value">
      <input
        aria-label={label}
        readOnly
        value={value}
        onFocus={(e) => e.target.select()}
      />
      <button
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(value);
            set("Copied");
          } catch {
            set("Select text");
          }
          setTimeout(() => set(""), 2000);
        }}
      >
        <Copy />
        {message || label}
      </button>
    </div>
  );
}
export function PersonalAccess({
  factory,
  agent,
}: {
  factory: string;
  agent: string;
}) {
  const [state, set] = useState<ResponseBody>({});
  const [pending, busy] = useState(false);
  const url = location.origin + "/mcp/" + factory + "/" + agent;
  useEffect(() => {
    let active = true;
    request(factory, agent, "status").then((s) => {
      if (active) set(s);
    });
    return () => {
      active = false;
    };
  }, [factory, agent]);
  async function send(action: string) {
    busy(true);
    set(await request(factory, agent, action));
    busy(false);
  }
  if (state.error) return <small role="alert">{state.error}</small>;
  return (
    <section>
      <CopyValue label="MCP URL" value={url} />
      <small>
        Use Streamable HTTP and a bearer key. Access starts when the agent is
        saved.
        {location.protocol !== "https:" &&
          " This local URL only works on this computer."}
      </small>
      {state.key && (
        <>
          <CopyValue label="Key" value={state.key} />
          <small>Copy this key now. It won’t be shown again.</small>
        </>
      )}
      <div className="pa-line">
        <button
          disabled={pending || state.configured === undefined}
          onClick={() => send("issue")}
        >
          {state.configured ? "Replace MCP key" : "Create MCP key"}
        </button>
        {state.configured && (
          <button disabled={pending} onClick={() => send("revoke")}>
            Revoke key
          </button>
        )}
      </div>
    </section>
  );
}

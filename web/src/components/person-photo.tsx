import { useEffect, useRef, useState } from "react";
import type { Agent } from "@/lib/factory";
import { picture } from "@/lib/picture";
import { Logo } from "./parts";

export function PersonPhoto({
  agent,
  update,
}: {
  agent: Agent;
  update: (picture?: string) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const current = useRef<typeof update | undefined>(update);
  useEffect(() => {
    current.current = update;
    return () => {
      current.current = undefined;
    };
  }, [update]);

  async function upload(file: File) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const url = await picture(file);
      current.current?.(url);
    } catch {
      setError("Choose a smaller PNG, JPEG or WebP image.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      className="pa-fields"
      role="group"
      aria-label="Profile picture"
      tabIndex={0}
      onPaste={(event) => {
        const file = Array.from(event.clipboardData.files).find((f) =>
          f.type.startsWith("image/"),
        );
        if (file) {
          event.preventDefault();
          void upload(file);
        }
      }}
    >
      <div className="pa-identity">
        <Logo agent={agent} size={48} />
        <div>
          Profile picture
          <div className="pa-line">
            <label className="upload">
              {busy ? "Loading…" : "Upload or paste photo"}
              <input
                type="file"
                disabled={busy}
                accept="image/png,image/jpeg,image/webp,image/gif"
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  event.target.value = "";
                  if (file) void upload(file);
                }}
              />
            </label>
            {agent.picture && (
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  setError("");
                  update();
                }}
              >
                Remove photo
              </button>
            )}
          </div>
        </div>
      </div>
      {error && <small role="alert">{error}</small>}
    </div>
  );
}

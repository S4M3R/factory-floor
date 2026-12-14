import { useEffect, useState, useImperativeHandle, type Ref } from "react";

type Props = {
  factory: string;
  agent: string;
  channel?: string;
  adding: boolean;
  ref: Ref<() => Promise<boolean>>;
};
async function request(input: object) {
  const res = await fetch("/api/personal-webhook", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  });
  const data = await res.json();
  return {
    configured: data.configured as boolean | undefined,
    error: data.error as string | undefined,
  };
}

export function Webhook({ factory, agent, channel, adding, ref }: Props) {
  const [url, setUrl] = useState("");
  const [key, setKey] = useState("");
  const [configured, setConfigured] = useState(false);
  const [available, setAvailable] = useState(true);
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  useEffect(() => {
    let active = true;
    request({ factory, agent, action: "status" })
      .then((r) => {
        if (active) {
          setAvailable(!r.error);
          setConfigured(!!r.configured);
          setMessage(r.error ?? "");
        }
      })
      .catch(() => {
        if (active) setMessage("Could not check webhook status.");
      });
    return () => {
      active = false;
    };
  }, [factory, agent]);
  async function submit(action: "save" | "test" | "delete") {
    setBusy(true);
    setMessage("");
    try {
      const res = await request({
        factory,
        agent,
        action,
        channel,
        ...(action === "save" ? { url, key } : {}),
      });
      if (res.error) {
        setMessage(res.error);
        return false;
      }
      setConfigured(!!res.configured);
      setEditing(false);
      setUrl("");
      setKey("");
      if (action === "test") setMessage("Test delivered.");
      return true;
    } catch {
      setMessage("Could not reach the webhook service.");
      return false;
    } finally {
      setBusy(false);
    }
  }
  useImperativeHandle(
    ref,
    () => async () => (!url && !key ? true : submit("save")),
  );
  return (
    <section>
      <div className="pa-line">
        <h3>
          {configured ? "Wake-up webhook · saved" : "Wake it up (optional)"}
        </h3>
        {configured && (
          <button
            disabled={busy}
            onClick={() => {
              setEditing(!editing);
              setUrl("");
              setKey("");
            }}
          >
            {editing ? "Cancel" : "Replace"}
          </button>
        )}
      </div>
      {!available ? null : !configured || editing ? (
        <>
          <input
            aria-label="Webhook URL"
            type="password"
            autoComplete="off"
            placeholder="Wake URL…"
            maxLength={4096}
            value={url}
            onChange={(e) => setUrl(e.target.value)}
          />
          <input
            aria-label="Bearer key"
            type="password"
            autoComplete="new-password"
            placeholder="Bearer key (if required)"
            maxLength={2048}
            value={key}
            onChange={(e) => setKey(e.target.value)}
          />
          <small>
            While enabled, cloud workers POST task ID, channel and title.
            Otherwise, have your agent poll Board.
          </small>
          {!adding && (
            <div className="pa-line">
              <button disabled={busy || !url} onClick={() => submit("save")}>
                Save webhook
              </button>
            </div>
          )}
        </>
      ) : (
        <div className="pa-line">
          <button disabled={busy || !channel} onClick={() => submit("test")}>
            Send test
          </button>
          <button disabled={busy} onClick={() => submit("delete")}>
            Remove webhook
          </button>
        </div>
      )}
      {message && <small role="status">{message}</small>}
    </section>
  );
}

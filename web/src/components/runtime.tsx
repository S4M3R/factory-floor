import {
  createContext,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";
import { Play, Square, Plus } from "lucide-react";
import type { Run } from "@/lib/control";
import type { SandboxRun } from "@/lib/live";
const Context = createContext<ReturnType<typeof useCloudRuns> | null>(null);
export function RuntimeProvider({
  children,
  localOnly = false,
}: {
  children: ReactNode;
  localOnly?: boolean;
}) {
  const value = useCloudRuns(localOnly);
  return <Context.Provider value={value}>{children}</Context.Provider>;
}
export function useRuntime() {
  const value = useContext(Context);
  if (!value) throw Error("Missing runtime provider");
  return value;
}
function useCloudRuns(localOnly: boolean) {
  const [pending, show] = useState<Record<string, SandboxRun>>({});
  const [reload, refresh] = useState(0);
  function track(agent: string, report: SandboxRun) {
    show((old) => ({ ...old, [agent]: report }));
    refresh((v) => v + 1);
  }
  const [run, setRun] = useState<Run>();
  const [unavailable, setUnavailable] = useState(false);
  useEffect(() => {
    if (localOnly) return;
    const ac = new AbortController();
    async function poll() {
      try {
        const r = await fetch("/api/runtime", {
          signal: AbortSignal.any([ac.signal, AbortSignal.timeout(15000)]),
          cache: "no-store",
        });
        if (!r.ok) throw Error();
        const data: Run = await r.json();
        if (ac.signal.aborted) return;
        setRun(data);
        show((old) => {
          const next = { ...old };
          for (const [id, p] of Object.entries(old)) {
            const actual = data.sandboxes?.[id];
            if (
              (p.taskId && data.tasks?.[p.taskId]) ||
              (actual?.updatedAt && actual.updatedAt > (p.updatedAt ?? ""))
            )
              delete next[id];
          }
          return next;
        });
        setUnavailable(false);
      } catch {
        if (!ac.signal.aborted) setUnavailable(true);
      }
      if (!ac.signal.aborted)
        setTimeout(() => {
          if (!ac.signal.aborted) void poll();
        }, 3500);
    }
    void poll();
    return () => ac.abort();
  }, [reload, localOnly]);
  return {
    run,
    setRun,
    unavailable,
    track,
    executions: { ...run?.sandboxes, ...pending },
  };
}
export function Runtime({
  disabled,
  gatewayBlocked,
  notify,
}: {
  disabled: boolean;
  gatewayBlocked: boolean;
  notify: (s: string) => void;
}) {
  const { run, setRun } = useRuntime();
  const [busy, setBusy] = useState(false);
  async function control(action: string) {
    setBusy(true);
    try {
      const res = await fetch("/api/runtime", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action }),
      });
      const state = await res.json();
      if (!res.ok) throw Error(state.error);
      setRun(state);
      if (state.task)
        notify("Research snapshot queued · open #ideas for approval");
    } catch (e) {
      notify(e instanceof Error ? e.message : "Runtime unavailable");
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="runtime">
      <h2>
        Cloud agents{" "}
        <span className={run?.running ? "watching" : ""}>
          {run?.running ? "● enabled" : "disabled"}
        </span>
      </h2>
      <div>
        <button
          disabled={busy || !run?.cloud || (disabled && !run.running)}
          onClick={() => control(run?.running ? "stop" : "start")}
        >
          {run?.running ? (
            <>
              <Square />
              Disable
            </>
          ) : (
            <>
              <Play />
              Enable
            </>
          )}
        </button>
        <button
          className="primary"
          disabled={busy || disabled || !run?.cloud}
          title="Start agents and queue a new research snapshot"
          onClick={() => control("run")}
        >
          <Plus />
          Run once
        </button>
      </div>
      {run && !run.cloud && <small>Manage workers on Vercel</small>}
      {gatewayBlocked && (
        <small>AI Gateway not connected · see failed task</small>
      )}
      {run?.error && <small>{run.error}</small>}
    </div>
  );
}

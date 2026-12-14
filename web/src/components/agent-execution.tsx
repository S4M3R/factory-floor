import {
  CheckCircle2,
  CircleAlert,
  Clock3,
  Copy,
  LoaderCircle,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { Agent } from "@/lib/factory";
import type { SandboxRun } from "@/lib/live";
import "./agent-execution.css";

function Session({ id }: { id: string }) {
  const [status, setStatus] = useState("Copy");
  async function copy() {
    try {
      await navigator.clipboard.writeText(id);
      setStatus("Copied");
    } catch {
      setStatus("Select ID to copy");
    }
  }
  return (
    <div className="execution-session">
      <span>Droid session</span>
      <button type="button" onClick={copy} aria-label="Copy Droid session ID">
        <Copy /> {status}
      </button>
      <code>{id}</code>
    </div>
  );
}

function LogTail({ text }: { text: string }) {
  const element = useRef<HTMLPreElement>(null);
  useEffect(() => {
    const el = element.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [text]);
  return (
    <pre aria-label="Latest run logs" ref={element}>
      {text}
    </pre>
  );
}

export function AgentExecution({
  agent,
  report,
  now,
  unavailable,
}: {
  agent: Agent;
  report?: SandboxRun;
  now: number;
  unavailable: boolean;
}) {
  if (!report)
    return unavailable ? (
      <p className="agent-execution">Run status unavailable</p>
    ) : null;
  const {
    title,
    step,
    error,
    finishedAt,
    startedAt,
    updatedAt,
    sessionId,
    credits,
    logs,
  } = report;
  const stamp = finishedAt ?? updatedAt ?? startedAt;
  const date = stamp ? new Date(stamp) : undefined;
  const failed = !!error || step.startsWith("Failed");
  const ended =
    !!finishedAt || failed || step === "Completed" || step === "Stopped";
  const stale =
    !ended && (unavailable || !date || now - date.getTime() > 90000);
  const active =
    !ended && !stale && step !== "Queued" && step !== "Requesting run";
  const Icon = failed
    ? CircleAlert
    : active
      ? LoaderCircle
      : ended
        ? CheckCircle2
        : Clock3;
  return (
    <section
      className="agent-execution"
      aria-label={agent.name + " execution"}
      data-phase={
        failed
          ? "failed"
          : stale || step === "Queued" || step === "Stopped"
            ? "waiting"
            : "ok"
      }
    >
      <div className="execution-status" role="status">
        <Icon
          aria-hidden
          className={
            active ? "animate-spin motion-reduce:animate-none" : undefined
          }
        />
        <strong>
          {stale ? "Last update · " : active ? "Running · " : ""}
          {step}
        </strong>
      </div>
      {title && <p>{title}</p>}
      {error && <p role="alert">{error}</p>}
      {stale && (
        <small>
          {unavailable
            ? "Live updates unavailable"
            : "Waiting for a fresh update"}
        </small>
      )}
      <div className="execution-meta">
        {date && (
          <time dateTime={stamp} title={date.toLocaleString()}>
            {ended ? "Ended" : step === "Queued" ? "Queued" : "Updated"}{" "}
            {now > 0 &&
              date.toDateString() !== new Date(now).toDateString() &&
              date.toLocaleDateString([], { month: "short", day: "numeric" }) +
                " "}
            {date.toLocaleTimeString([], {
              hour: "2-digit",
              minute: "2-digit",
              second: "2-digit",
            })}
          </time>
        )}
        {credits != null && (
          <span>
            {credits.toLocaleString(undefined, { maximumFractionDigits: 6 })}{" "}
            Factory credits
          </span>
        )}
      </div>
      {!!logs.length && <LogTail text={logs.slice(-5).join("\n")} />}
      {sessionId && <Session key={sessionId} id={sessionId} />}
    </section>
  );
}

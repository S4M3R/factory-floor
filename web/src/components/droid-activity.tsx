import { WatchButton } from "./video-player";
import { useState } from "react";
import { ArrowUpRight, Copy, Play } from "lucide-react";
import type { Agent } from "@/lib/factory";
import { elapsed, type Task } from "@/lib/live";
import { droidStatus } from "@/lib/droid-status";
import { textOnlyBrief } from "@/lib/recording";
import { holder } from "@/lib/queue";
import { useRuntime } from "./runtime";
import "./droid-activity.css";

const time = (stamp: string) =>
  new Date(stamp).toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });

export function DroidActivity({
  factory,
  task,
  agents,
  inspect,
  now,
  canWrite,
}: {
  factory: string;
  task: Task;
  agents: Agent[];
  inspect: (id: string) => void;
  now: number;
  canWrite: boolean;
}) {
  const { run, setRun, unavailable, track } = useRuntime();
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const { attempt, headline, missing } = droidStatus(task, run);
  const agent = attempt?.agentId
    ? agents.find((a) => a.id === attempt.agentId)
    : agents.length === 1
      ? agents[0]
      : undefined;
  const actor =
    attempt?.agentName ??
    (task.state === "claimed" && task.actor ? holder(task.actor) : undefined);
  const pending = task.state === "ready" && !task.managedBy;
  const manual =
    task.personalPool &&
    !task.readyReview &&
    task.state === "ready" &&
    agents.length > 0;
  const [requested, request] = useState(false);
  async function pickup(id: string) {
    setBusy(true);
    setNotice("");
    try {
      const res = await fetch("/api/runtime", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "pickup",
          factory,
          agent: id,
          taskId: task.id,
          version: task.version,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw Error(data.error);
      track(id, {
        title: task.text.split("\n")[0],
        taskId: task.id,
        step: "Queued",
        updatedAt: new Date().toISOString(),
        logs: [],
      });
      request(true);
    } catch (e) {
      setNotice(e instanceof Error ? e.message : "Pickup failed");
    } finally {
      setBusy(false);
    }
  }
  async function enable() {
    setBusy(true);
    setNotice("");
    try {
      const res = await fetch("/api/runtime", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "start" }),
      });
      if (!res.ok) throw Error();
      setRun(await res.json());
    } catch {
      setNotice("Could not enable cloud agents. Check the sidebar and retry.");
    } finally {
      setBusy(false);
    }
  }
  async function copy() {
    try {
      await navigator.clipboard.writeText(
        location.origin + "/?task=" + encodeURIComponent(task.id),
      );
      setNotice("Task link copied");
    } catch {
      setNotice("Couldn't copy the task link.");
    }
  }
  return (
    <section className={"droid-activity " + task.state}>
      <div role="status" className="droid-phase">
        <i />{" "}
        <strong>
          {manual
            ? requested
              ? "Pickup requested"
              : "Personal Board task · manual pickup"
            : headline}
        </strong>
        {attempt?.startedAt && (
          <time dateTime={attempt.startedAt}>
            Picked up {time(attempt.startedAt)}
          </time>
        )}
      </div>
      <div className="droid-links">
        {agent ? (
          <button onClick={() => inspect(agent.id)}>
            {actor ?? agent.name} <ArrowUpRight size={13} />
          </button>
        ) : (
          <span>{actor ?? agents.map((a) => a.name).join(", ")}</span>
        )}
        <button onClick={copy}>
          <Copy size={12} /> Copy task link
        </button>
      </div>
      {manual && !requested && (
        <>
          <p>
            Cloud agents skip tasks owned by another account. Run this one with
            its usual handoffs.
          </p>
          <div className="droid-links">
            {run?.cloud && !run.running ? (
              <button disabled={busy || !canWrite} onClick={enable}>
                Enable cloud agents
              </button>
            ) : (
              agents.map((a) => (
                <button
                  key={a.id}
                  disabled={busy || !canWrite || !run?.running}
                  onClick={() => pickup(a.id)}
                >
                  <Play size={12} /> Run {a.name}
                </button>
              ))
            )}
          </div>
        </>
      )}
      {pending &&
        (!agents.length ? (
          <p>No Droid watches this queue.</p>
        ) : unavailable ? (
          <p>Cloud status unavailable</p>
        ) : !run ? (
          <p>Checking cloud agents…</p>
        ) : !run.cloud ? (
          <p>Open the deployed editor to enable cloud agents.</p>
        ) : run.running ? (
          <p>Cloud agents enabled · waiting for a claim</p>
        ) : (
          <div className="droid-links">
            Cloud agents disabled
            {canWrite && (
              <button disabled={busy} onClick={enable}>
                <Play size={12} /> {busy ? "Enabling…" : "Enable cloud agents"}
              </button>
            )}
          </div>
        ))}
      {missing && (
        <p>
          {textOnlyBrief(task.labels ?? {}, task.text)
            ? "Retry from the written brief or attach a recording."
            : "Upload a recording to retry this task."}
        </p>
      )}
      {attempt && (
        <>
          {task.state === "claimed" && (
            <p>
              {unavailable ? "Live updates unavailable · last step " : ""}
              {attempt.step}
            </p>
          )}
          {task.state === "failed" && !missing && <p>{attempt.step}</p>}
          {attempt.finishedAt ? (
            <small>Ended {time(attempt.finishedAt)}</small>
          ) : (
            attempt.updatedAt && (
              <small>
                Updated {elapsed(now - Date.parse(attempt.updatedAt))} ago
              </small>
            )
          )}
          {attempt.artifactUrl?.startsWith("/api/thread?") && (
            <WatchButton src={attempt.artifactUrl} title={attempt.title} />
          )}
          <details>
            <summary>
              Run details{attempt.sessionId ? " · Droid session" : ""}
            </summary>
            {attempt.model && <div>Model · {attempt.model}</div>}
            {attempt.sessionId && (
              <div>
                Sandbox-local session · <code>{attempt.sessionId}</code>
              </div>
            )}
            {attempt.sandboxId && (
              <div>
                Vercel Sandbox · <code>{attempt.sandboxId}</code>
              </div>
            )}
            {attempt.credits !== undefined && (
              <div>{attempt.credits.toLocaleString()} Factory credits</div>
            )}
            {attempt.logs.length > 0 && <pre>{attempt.logs.join("\n")}</pre>}
          </details>
        </>
      )}
      {notice && <small role="status">{notice}</small>}
    </section>
  );
}

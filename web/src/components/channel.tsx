import { guestActions, guestComments } from "@/lib/guest-tasks";
import { VideoPlayer, WatchButton } from "./video-player";
import { attachmentUrl, playable, showcaseUrl } from "@/lib/video";
import { ClipDrop } from "./clip-drop";
import { useEffect, useState, type ReactNode } from "react";
import Markdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { ChevronDown, Plus, X } from "lucide-react";
import {
  elapsed,
  states,
  taskTitle,
  type Task,
  type Queue,
  type Snapshot,
  type ThreadItem,
} from "@/lib/live";
import {
  recording,
  recordingLink,
  footage,
  needsClip,
  textOnlyBrief,
  isRenderReply,
} from "@/lib/recording";
import { DroidActivity } from "./droid-activity";
import { droidStatus } from "@/lib/droid-status";
import { contentPrefix, type Agent } from "@/lib/factory";

import {
  holder,
  queueFace,
  isApproval,
  reviewOrder,
  reviewLink,
} from "@/lib/queue";

export function QueueFace({
  name,
  queue,
  hot,
  compact,
  playback,
  openReview,
}: {
  name: string;
  queue: Queue;
  hot: boolean;
  compact?: boolean;
  playback?: boolean;
  openReview?: () => void;
}) {
  const { quiet, metrics, rows, more } = queueFace(queue);
  // Keep a finished reel playable even if newer work takes the preview slots.
  if (playback && !compact && !rows.some(({ task }) => task.video)) {
    const reel = queue.completed.find(
      (t) => t.video && showcaseUrl(t.id, t.video.id),
    );
    if (reel)
      rows.push({ task: reel, label: taskTitle(reel), fact: undefined });
  }
  const failed = queue.counts.failed;
  const reviews = queue.active.filter(isApproval).length;
  return (
    <>
      <div className="folder" title={name}>
        <i className="triangle" />
        {name === "to-record" && (
          <span className="linear-mark" role="img" aria-label="Linear" />
        )}
        #{name.split("/").at(-1)}
      </div>
      {!compact &&
        queue.tasks.some((t) => t.path === footage && !guestComments(t)) && (
          <ClipDrop tasks={queue.tasks} />
        )}
      {compact ? (
        queue.count ? (
          <b>{queue.count} waiting</b>
        ) : queue.counts.claimed ? (
          <b>{queue.counts.claimed} claimed</b>
        ) : queue.doneToday ? (
          <b>{queue.doneToday} done</b>
        ) : failed ? (
          <b>{failed} failed</b>
        ) : null
      ) : quiet ? (
        <div className="quiet-line">
          <span>nothing waiting</span>
          {queue.doneToday > 0 && <span>{queue.doneToday} done today</span>}
        </div>
      ) : (
        <>
          <div className="counts">
            {metrics.map(({ state, label, count }) => (
              <span key={state} className={state}>
                <b>{count}</b> {label}
              </span>
            ))}
            {queue.count > 0 && (
              <small className={hot ? "oldest hot" : "oldest"}>
                oldest {elapsed(queue.oldest)}
              </small>
            )}
          </div>
          <div className="segments">
            {metrics.map(({ state, count }) => (
              <i key={state} className={state} style={{ flexGrow: count }} />
            ))}
          </div>
        </>
      )}
      {!compact && rows.length > 0 && (
        <div className="titles" key={rows.map(({ task }) => task.id).join()}>
          {rows.map(({ task, label, fact }) => (
            <div key={task.id} title={taskTitle(task)}>
              <i className={task.state} />
              {playback &&
                task.video &&
                (!guestComments(task) ||
                  showcaseUrl(task.id, task.video.id)) && (
                  <WatchButton
                    compact
                    title={taskTitle(task)}
                    src={attachmentUrl(task.id, task.video.id)}
                  />
                )}
              <span>{label}</span>
              {fact && <small title={fact}>{fact}</small>}
            </div>
          ))}
        </div>
      )}
      {!compact && !!reviews && openReview && (
        <button
          className="review-queue nodrag nopan"
          onClick={(e) => {
            e.stopPropagation();
            openReview();
          }}
        >
          Review {reviews === 1 ? "task" : reviews + " tasks"} →
        </button>
      )}
      {!compact && (more > 0 || failed > 0) && (
        <div className="queue-footer">
          {more > 0 && <span>+{more} more</span>}
          {failed > 0 && (
            <span className="failed">
              <b>{failed}</b> failed
            </span>
          )}
        </div>
      )}
    </>
  );
}
function Body({ text }: { text: string }) {
  if (!text.trim()) return null;
  return (
    <div className="markdown">
      <Markdown
        skipHtml
        remarkPlugins={[remarkGfm]}
        components={{
          img: ({ alt }) => <span>{alt}</span>,
          a: ({ href, children }) => (
            <a href={href} target="_blank" rel="noreferrer">
              {children}
            </a>
          ),
        }}
      >
        {text}
      </Markdown>
    </div>
  );
}
function Extras({ entry, root }: { entry: ThreadItem; root: string }) {
  const reactions = Object.entries(entry.reactions).filter(
    ([, people]) => people.length > 0,
  );
  if (!entry.files.length && !reactions.length) return null;
  return (
    <>
      {entry.files.filter(playable).map((file) => (
        <VideoPlayer
          key={file.id}
          title={file.name}
          src={attachmentUrl(root, file.id)}
        />
      ))}
      <div className="extras">
        {entry.files.map((a) => (
          <a key={a.id} download href={attachmentUrl(root, a.id)}>
            ↧ {playable(a) ? "Download " : ""}
            {a.name}
          </a>
        ))}
        {reactions.map(([emoji, people]) => (
          <span key={emoji}>
            {emoji} {people.length}
          </span>
        ))}
      </div>
    </>
  );
}

type Action =
  "rerender" | "deliver" | "approve" | "cancel" | "reopen" | "create" | "reply";
type Act = (action: Action, id: string, text?: string) => Promise<boolean>;
function waitingForVideo(t: Task) {
  return (
    t.path === footage &&
    t.state === "blocked" &&
    !isApproval(t) &&
    !t.managedBy &&
    needsClip(t.state, t.labels?.["factory.clip"])
  );
}

function Card({
  task: t,
  snapshot,
  canWrite,
  act,
  busy,
}: {
  task: Task;
  snapshot: Snapshot;
  canWrite: boolean;
  act: Act;
  busy: boolean;
}) {
  const guest = !!guestActions(snapshot);
  const [entries, show] = useState<ThreadItem[]>();
  const [reply, setReply] = useState("");
  const [reason, setReason] = useState<string>();
  const [refresh, reload] = useState(0);
  useEffect(() => {
    if (guest) return;
    const ac = new AbortController();
    fetch("/api/thread?id=" + encodeURIComponent(t.id), { signal: ac.signal })
      .then(async (r) => {
        if (!r.ok) throw Error("Thread unavailable");
        return r.json();
      })
      .then(show)
      .catch(() => {
        if (!ac.signal.aborted) show([]);
      });
    return () => ac.abort();
  }, [guest, t.id, t.replies, t.version, refresh]);
  const seconds = Math.max(
    0,
    Math.ceil((Date.parse(t.until ?? "") - snapshot.now) / 1000),
  );
  const review = isApproval(t);
  const needsUpload = waitingForVideo(t);
  const rendered =
    t.state === "failed" &&
    t.path === footage &&
    entries
      ?.slice(1)
      .reverse()
      .filter((entry) =>
        isRenderReply({ text: entry.text, attachments: entry.files }),
      )
      .flatMap((entry) => entry.files)
      .find((file) => file.name === "factory-cut.mp4");
  const missingClip = droidStatus(t, undefined).missing;
  const canGenerate = missingClip && textOnlyBrief(t.labels ?? {}, t.text);
  const ownerLink = reviewLink(t);
  const labels = Object.entries(t.labels ?? {}).filter(
    ([k, v]) =>
      v &&
      ![
        "source",
        "board.task",
        "factory.worker",
        "linear.url",
        "factory",
        "factory.clip",
        "factory.render",
        "factory.rerender",
        "factory.recording",
      ].includes(k),
  );
  const open = !["completed", "canceled", "ping"].includes(t.state);
  const canCancel = open && !t.managedBy;
  const controls = canWrite && (
    <>
      {(canCancel || t.readyReview) && (
        <div className="actions">
          {((t.state === "blocked" && !needsUpload) || t.readyReview) && (
            <button
              className="primary"
              disabled={busy}
              onClick={() => act("approve", t.id)}
            >
              {t.readyReview
                ? "Approve → " + t.readyReview
                : review
                  ? "Approve"
                  : "Unblock"}
            </button>
          )}
          {t.state === "failed" && (!missingClip || canGenerate) && (
            <button
              className="primary"
              disabled={busy}
              onClick={() =>
                rendered
                  ? act("deliver", t.id, rendered.id)
                  : act("reopen", t.id)
              }
            >
              {rendered
                ? "Retry delivery"
                : canGenerate
                  ? "Retry without footage"
                  : "Reopen"}
            </button>
          )}

          {canCancel && (
            <button
              disabled={busy}
              onClick={() => setReason(reason === undefined ? "" : undefined)}
            >
              {review ? "Reject" : "Cancel task"}
            </button>
          )}
        </div>
      )}
      {canCancel && reason !== undefined && (
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (await act("cancel", t.id, reason)) setReason(undefined);
          }}
        >
          <input
            autoFocus
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder={
              review ? "Reason for rejection" : "Reason for cancellation"
            }
            maxLength={950}
          />
          <button disabled={busy || !reason.trim()}>Confirm</button>
        </form>
      )}
    </>
  );
  return (
    <div className="card-details">
      {guest && t.video && showcaseUrl(t.id, t.video.id) && (
        <Extras
          entry={{
            files: [t.video],
            reactions: {},
            text: t.text,
            by: t.author ?? "",
          }}
          root={t.id}
        />
      )}
      {entries?.[0] && <Extras entry={entries[0]} root={t.id} />}
      {canWrite &&
        !guest &&
        t.path === footage &&
        !t.managedBy &&
        t.state === "completed" && (
          <div className="decision">
            <p>Use the saved Droid settings and keep the previous cut.</p>
            <div className="actions">
              <button
                className="primary"
                disabled={busy}
                onClick={() => act("rerender", t.id)}
              >
                Re-render video
              </button>
            </div>
          </div>
        )}
      {rendered && (
        <div className="decision">
          <WatchButton
            title={taskTitle(t)}
            src={attachmentUrl(t.id, rendered.id)}
          />
          <p>Video saved here. The handoff failed.</p>
        </div>
      )}
      {review && (
        <div className="decision">
          {ownerLink ? (
            <a href={ownerLink} target="_blank" rel="noreferrer">
              Review in {t.managedBy} ↗
            </a>
          ) : (!t.managedBy || t.readyReview) && !canWrite ? (
            <p>Approval needs a live connection to this content queue.</p>
          ) : (
            controls
          )}
        </div>
      )}
      <div className="byline">
        {t.author && "by " + t.author}
        {t.assignee && " · assigned to " + holder(t.assignee)}
      </div>
      {open &&
        t.managedBy &&
        !t.readyReview &&
        !ownerLink &&
        !t.personalPool && <p>Manage this task in {t.managedBy}.</p>}
      {t.state === "claimed" && (
        <p className="lease">
          Held by {holder(t.actor ?? "agent")}
          {seconds > 0 && (
            <>
              {" "}
              · lease {Math.floor(seconds / 60)}:
              {String(seconds % 60).padStart(2, "0")} left
            </>
          )}{" "}
          {t.typing && " · " + t.typing + "…"}
        </p>
      )}
      {!!t.needs?.length && (
        <div className="needs">
          needs{" "}
          {t.needs.map((id) => {
            const source = snapshot.tasks.find((s) => s.id === id);
            return (
              <span key={id} title={id}>
                {source?.state === "completed" && "✓ "}
                {source ? taskTitle(source) : id}
              </span>
            );
          })}
        </div>
      )}
      <Body
        text={
          t.text.startsWith("# ") || (missingClip && !t.text.includes("\n"))
            ? t.text.slice(
                t.text.indexOf("\n") < 0 ? t.text.length : t.text.indexOf("\n"),
              )
            : t.text
        }
      />
      {needsUpload && (
        <div className="result blocked">
          <b>Video needed</b>
          {t.labels?.["factory.clip"] === "drive" && (
            <p>The Drive link is saved. The editor needs the video file.</p>
          )}
          {canWrite ? (
            <>
              <p>Uploading the clip unblocks this task automatically.</p>
              <ClipDrop tasks={[t]} />
            </>
          ) : (
            <p>Reconnect to upload the video.</p>
          )}
        </div>
      )}
      {t.result && !missingClip && !needsUpload && (
        <div className={"result " + t.state}>
          <b>
            {t.state === "completed"
              ? "Result"
              : t.state === "blocked"
                ? "Review"
                : "Reason"}
          </b>
          <Body text={t.result} />
        </div>
      )}
      {labels.length > 0 && (
        <div className="labels">
          {labels.map(([k, v]) => (
            <span key={k}>
              {k}={v}
            </span>
          ))}
        </div>
      )}
      {guest &&
        guestComments(t)?.map((comment, i) => (
          <div className="thread-entry" key={i}>
            <b>You</b>
            <Body text={comment} />
          </div>
        ))}
      {entries?.slice(1).map((entry, i) => (
        <div className="thread-entry" key={i}>
          <b>{entry.by}</b>
          <Body text={entry.text} />
          <Extras entry={entry} root={t.id} />
        </div>
      ))}
      {entries?.length === 0 && (
        <button onClick={() => reload((v) => v + 1)}>Retry thread</button>
      )}
      {canWrite && (
        <>
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (await act("reply", t.id, reply)) {
                setReply("");
                reload((v) => v + 1);
              }
            }}
          >
            <input
              placeholder="Reply in the thread…"
              value={reply}
              maxLength={9900}
              onChange={(e) => setReply(e.target.value)}
            />
            <button disabled={busy || !reply.trim()}>Reply</button>
          </form>
          {!review && controls}
        </>
      )}
    </div>
  );
}
export function ChannelPanel({
  factory,
  droids,
  openDroid,
  path,
  queue,
  snapshot,
  status,
  task,
  children,
  share,
  close,
}: {
  path: string;
  factory: string;
  droids: Agent[];
  openDroid: (id: string) => void;
  queue: Queue;
  snapshot: Snapshot;
  status: string;
  task?: string;
  children: ReactNode;
  share: () => void;
  close: () => void;
}) {
  const [rerendered, setRerendered] = useState<string>();
  const [filter, setFilter] = useState("");
  const [selected, select] = useState(task);
  const [draft, create] = useState<string>();
  const [error, fail] = useState("");
  const [busy, setBusy] = useState(false);
  const tabs = [...states, "ping"].filter((state) => queue.counts[state] > 0);
  const videos = queue.tasks.filter(
    (t) => t.video && showcaseUrl(t.id, t.video.id),
  );
  if (videos.length && videos.length < queue.tasks.length) tabs.push("videos");
  const current = tabs.includes(filter) ? filter : "";
  const list = reviewOrder(
    current === "videos"
      ? videos
      : queue.tasks.filter((t) => !current || current === t.state),
    selected === task ? task : undefined,
  );
  const active =
    selected === ""
      ? ""
      : (list.find((t) => t.id === selected)?.id ?? list[0]?.id);
  const guest = status === "In this tab" || !!guestActions(snapshot);
  const canWrite =
    guest || (status === "Live" && path.startsWith(contentPrefix));
  const act: Act = async (action, id, text) => {
    setBusy(true);
    fail("");
    try {
      if (guest) {
        const change = guestActions(snapshot);
        if (!change) throw Error("Wait for the local queue to load.");
        change({ action, id, path, text, factory });
        if (action === "create") {
          setFilter("");
          select(id);
        }
        if (action === "approve" || action === "cancel") select(undefined);
        return true;
      }
      const res = await fetch("/api/tasks", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action,
          id,
          text,
          path,
          ...(action === "rerender" && { requestId: crypto.randomUUID() }),
          ...((action === "approve" || action === "rerender") && {
            version: queue.tasks.find((t) => t.id === id)?.version,
            factory: ["content", "editing"].includes(factory)
              ? factory
              : undefined,
          }),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw Error(data.error);
      if (action === "rerender") setRerendered(data.id);
      if (action === "create" || action === "rerender") {
        setFilter("");
        select(data.id);
      }
      if (action === "approve" || action === "cancel") select(undefined);
      return true;
    } catch (e) {
      fail(e instanceof Error ? e.message : "Action failed");
      return false;
    } finally {
      setBusy(false);
    }
  };
  return (
    <aside className="inspector channel-panel">
      <header>
        <i className="triangle" />
        <b>#{path.split("/").at(-1)}</b>
        <span title={path}>{path}</span>
        <small className={status === "Live" ? "watching" : ""}>
          ● {status}
        </small>
        <button title="Close channel" onClick={close}>
          <X />
        </button>
      </header>
      {tabs.length > 0 && (
        <nav>
          {["", ...tabs].map((state) => (
            <button
              key={state}
              aria-pressed={current === state}
              onClick={() => {
                setFilter(state);
                select(undefined);
              }}
            >
              {state || "all"}{" "}
              {state === "videos"
                ? videos.length
                : state
                  ? queue.counts[state]
                  : queue.tasks.length}
            </button>
          ))}
        </nav>
      )}
      <div className="scroll">
        <button className="share-input" onClick={share}>
          ↗ Connect to another factory…
        </button>
        <details className="settings">
          <summary>Channel settings & connections</summary>
          {children}
        </details>
        {!guest && path === recording && (
          <p className="no-tasks">
            {snapshot.linear
              ? snapshot.drive
                ? "Attach a video or share a Drive link in Linear, then mark the issue Done."
                : "Attach the clip directly in Linear before marking Done. Drive links are saved but not fetched."
              : "Linear is not connected here. New recordings stay on Board."}
          </p>
        )}
        {!guest && path === footage && (
          <p className="no-tasks">
            Type a brief to generate motion graphics without a clip.{" "}
            {snapshot.drive ? (
              <>
                Drive folders use the most recently modified video.{" "}
                <a href="/api/mcp/drive">Authorize read-only Drive access</a>
              </>
            ) : (
              "Drive links are saved but not fetched. Attach your video in Linear before marking Done, or upload it here."
            )}
          </p>
        )}
        {list.map((t) => (
          <article className={"task-card " + t.state} key={t.id}>
            <button
              className="summary"
              aria-expanded={active === t.id}
              onClick={() => select(active === t.id ? "" : t.id)}
            >
              <span className="pill">
                {isApproval(t)
                  ? "Needs approval"
                  : t.state +
                    (t.kind ? " · " + t.kind.replaceAll("_", " ") : "")}
              </span>
              <b>{taskTitle(t)}</b>
              <small>{elapsed(snapshot.now - Date.parse(t.createdAt))}</small>
              <ChevronDown />
            </button>
            {!guest && path === recording && (
              <div className="linear-issue">
                {recordingLink(t.labels) ? (
                  <a
                    href={recordingLink(t.labels)}
                    target="_blank"
                    rel="noreferrer"
                  >
                    <span className="linear-mark" />{" "}
                    {t.labels?.issue || "Open in Linear"} ↗
                  </a>
                ) : (
                  t.labels?.issue || "No Linear issue linked"
                )}
                {t.labels?.state && " · " + t.labels.state}
              </div>
            )}
            {!guest &&
              active === t.id &&
              (path === footage || droids.length > 0) && (
                <DroidActivity
                  factory={factory}
                  task={t}
                  agents={droids}
                  inspect={openDroid}
                  canWrite={canWrite}
                  now={snapshot.now}
                />
              )}
            {!guest &&
              path === footage &&
              canWrite &&
              !isApproval(t) &&
              (active !== t.id || !waitingForVideo(t)) && (
                <ClipDrop tasks={[t]} />
              )}
            {active === t.id && (
              <Card
                task={t}
                snapshot={snapshot}
                canWrite={canWrite}

                act={act}
                busy={busy}
              />
            )}
          </article>
        ))}
        {!list.length && <p className="no-tasks">No tasks here yet.</p>}
      </div>
      {rerendered && (
        <div className="linear-issue" role="status">
          <a href={"?task=" + encodeURIComponent(rerendered)}>
            Open new render ↗
          </a>
        </div>
      )}
      {error && <div role="alert">{error}</div>}
      {draft !== undefined && (
        <form
          className="new-task"
          onSubmit={async (e) => {
            e.preventDefault();
            if (await act("create", crypto.randomUUID(), draft))
              create(undefined);
          }}
        >
          <textarea
            autoFocus
            maxLength={9900}
            placeholder="Title on the first line, then Markdown…"
            value={draft}
            onChange={(e) => create(e.target.value)}
          />
          <button disabled={busy || !draft.trim()}>Create</button>
        </form>
      )}
      <footer>
        <button
          disabled={!canWrite}
          onClick={() => create(draft === undefined ? "" : undefined)}
        >
          {draft === undefined ? (
            <>
              <Plus /> New task
            </>
          ) : (
            "Dismiss"
          )}
        </button>
        {guest ? (
          <small>In this tab · cloud workers off</small>
        ) : (
          <code>vercel board tail {path}</code>
        )}
      </footer>
    </aside>
  );
}

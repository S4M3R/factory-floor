"use client";

import { useEffect, useRef, useState } from "react";
import { Download, Film, Play, X } from "lucide-react";
import { taskTitle, type Snapshot } from "@/lib/live";
import { showcaseUrl } from "@/lib/video";
import { VideoPlayer } from "./video-player";

export function VisitorLibrary({
  snapshot,
  close,
}: {
  snapshot: Snapshot;
  close: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [selection, select] = useState<string>();
  useEffect(() => {
    const el = dialog.current!;
    el.showModal();
    return () => el.close();
  }, []);

  // Include published cuts and videos created in this tab. Never request private Board media.
  const clips = snapshot.tasks
    .flatMap((task) => {
      const src = task.video && showcaseUrl(task.id, task.video.id);
      if (!src) return [];
      const label = taskTitle(task).replace(/^Video · /i, "");
      const parts = label.split(" · ");
      const cut = parts.length > 1 ? parts.pop() : undefined;
      return [{ task, src, label, cut, title: parts.join(" · ") }];
    })
    .sort((a, b) => b.task.createdAt.localeCompare(a.task.createdAt));
  const current = clips.find((item) => item.task.id === selection) ?? clips[0];
  const media = current?.task.video?.type;
  const extension =
    media === "video/webm"
      ? "webm"
      : media === "video/quicktime"
        ? "mov"
        : "mp4";
  const credits = Number(current?.task.labels?.["factory.credits"]);
  const date = current && new Date(current.task.createdAt);
  return (
    <dialog
      className="visitor-library"
      ref={dialog}
      aria-labelledby="library-heading"
      onCancel={close}
      onKeyDown={(event) => event.stopPropagation()}
      onClick={(event) => {
        if (event.target === event.currentTarget) close();
      }}
    >
      <header>
        <Film size={19} aria-hidden />
        <strong id="library-heading">Video library</strong>
        {clips.length > 0 && (
          <span>
            {clips.length} {clips.length === 1 ? "cut" : "cuts"}
          </span>
        )}
        <button aria-label="Close video library" onClick={close}>
          <X />
        </button>
      </header>
      {current ? (
        <div className="library-body">
          <nav aria-label="Rendered videos">
            {clips.map(({ task, title, cut, label }, i) => (
              <button
                key={task.id}
                title={label}
                aria-pressed={current.task.id === task.id}
                onClick={() => select(task.id)}
              >
                <span aria-hidden>
                  {current.task.id === task.id ? (
                    <Play fill="currentColor" />
                  ) : (
                    String(i + 1).padStart(2, "0")
                  )}
                </span>
                <span>
                  {cut && <b>{cut}</b>}
                  {title}
                </span>
              </button>
            ))}
          </nav>
          <section aria-label="Selected video">
            <VideoPlayer
              key={current.src}
              src={current.src}
              title={current.label}
              autoPlay
            />
            <footer>
              <div aria-live="polite">
                <strong>{current.label}</strong>
                <div className="library-details">
                  {current.task.author && <span>{current.task.author}</span>}
                  {date && Number.isFinite(date.getTime()) && (
                    <time dateTime={current.task.createdAt}>
                      {date.toLocaleString(undefined, {
                        month: "short",
                        day: "numeric",
                        hour: "numeric",
                        minute: "2-digit",
                      })}
                    </time>
                  )}
                  {credits > 0 && (
                    <span>{credits.toLocaleString()} Factory credits</span>
                  )}
                </div>
              </div>
              <a
                href={current.src}
                download={
                  (current.label
                    .toLowerCase()
                    .replace(/[^a-z0-9]+/g, "-")
                    .replace(/^-|-$/g, "") || "factory-cut") +
                  "." +
                  extension
                }
                aria-label={"Download " + current.label}
              >
                <Download size={16} /> {extension.toUpperCase()}
              </a>
            </footer>
          </section>
        </div>
      ) : (
        <p>No published videos yet.</p>
      )}
      <style>{`
        .visitor-library {
          width:min(880px,96vw); max-height:94dvh; margin:auto; padding:0;
          background:var(--rail); color:var(--ink); border:1px solid var(--line);
          border-radius:10px; box-shadow:0 20px 90px #020c26a0;
        }
        .visitor-library::backdrop { background:#010e27d4; backdrop-filter:blur(5px) }
        .visitor-library header { height:52px; padding:0 14px 0 18px }
        .visitor-library header span { color:var(--soft); font-size:12px; letter-spacing:normal }
        .visitor-library header button { width:36px; height:36px; border-radius:5px }
        .visitor-library > p { padding:28px }
        .library-body { display:grid; grid-template-columns: minmax(220px,34%) minmax(0,1fr) }
        .library-body nav { overflow:auto; padding:8px; max-height:80dvh; scrollbar-width:thin }
        .library-body nav button {
          width:100%; padding:14px 10px; border-radius:5px; align-items:flex-start;
          justify-content:flex-start; gap:12px; text-align:left; overflow-wrap:anywhere;
          border:1px solid transparent; line-height:1.4;
        }
        .library-body nav button[aria-pressed=true] { border-color:var(--orange); background:var(--fill) }
        .library-body nav button > span:first-child { min-width:20px; color:var(--soft); font-size:12px; margin-top:2px }
        .library-body nav b { color:var(--soft); display:block; font-size:11px; letter-spacing:.07em; text-transform:uppercase; margin-bottom:4px }
        .library-body nav button[aria-pressed=true] :is(b,svg) { color:var(--orange) }
        .library-body section { background:#062653; border-left:1px solid var(--line); min-width:0 }
        .library-body .factory-video { border-radius:0; margin:0 }
        .library-body .factory-video video { height:64dvh; max-height:660px; display:block }
        .library-body footer { display:flex; align-items:center; gap:15px; padding:14px 16px; overflow-wrap:anywhere }
        .library-details { margin-top:5px; font-size:11px; color:var(--soft); display:flex; flex-wrap:wrap; gap:2px 14px }
        .library-body footer a {
          margin-left:auto; border:1px solid var(--line); border-radius:5px; flex:none;
          display:flex; align-items:center; gap:6px; padding:9px 12px; font-size:12px;
        }
        .library-body footer a:is(:hover,:focus-visible) { color:var(--orange); border-color:currentColor }
        @media(max-width:660px) {
          .library-body { grid-template-columns:minmax(0,1fr) }
          .library-body nav { display:flex; gap:6px; scroll-snap-type:x proximity }
          .library-body nav button { width:184px; flex:none; padding:8px; font-size:11px; gap:4px; scroll-snap-align:start }
          .library-body .factory-video video { height:51dvh }
          .library-body footer { padding:10px; font-size:12px; gap:8px }
        }
      `}</style>
    </dialog>
  );
}

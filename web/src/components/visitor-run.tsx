"use client";

import { useEffect, useRef, useState } from "react";
import {
  ArrowRight,
  Clapperboard,
  Download,
  Paperclip,
  Play,
  Sparkles,
  X,
} from "lucide-react";
import type { Agent, Factory } from "@/lib/factory";
import { guestActions, saveGuestVideo } from "@/lib/guest-tasks";
import type { Snapshot } from "@/lib/live";
import { renderVisitorVideo } from "@/lib/visitor-render";
import { visitorOutput } from "@/lib/visitor-script";
import { VideoPlayer } from "./video-player";
import "./visitor-run.css";

function agentsIn(factory: Factory) {
  return factory.nodes.flatMap((agent) => {
    if (agent.type !== "agent" || !["droid", "eve"].includes(agent.kind))
      return [];
    const outputs = factory.edges.flatMap((edge) => {
      if (edge.source !== agent.id || edge.kind !== "hands off to") return [];
      const target = factory.nodes.find((n) => n.id === edge.target);
      return target?.type === "channel" ? [target.path] : [];
    });
    return [{ agent, factory, outputs, key: factory.id + "/" + agent.id }];
  });
}
function channel(path: string) {
  return "#" + path.split("/").at(-1);
}

export function VisitorRun({
  snapshot,
  factories,
  initialAgent,
  close,
}: {
  snapshot: Snapshot;
  factories: Factory[];
  initialAgent?: Agent;
  close: () => void;
}) {
  const options = factories.flatMap(agentsIn);
  const editor = options.find(
    (o) => o.agent.operation === "edit" && o.outputs.length,
  );
  const first =
    options.find((o) => o.agent === initialAgent) ??
    options.find((o) => o.agent.id === initialAgent?.id) ??
    editor ??
    options[0];
  const [key, pick] = useState(first?.key);
  const selected = options.find((o) => o.key === key) ?? first;
  const [output, setOutput] = useState("");
  const path =
    selected?.outputs.find((p) => p === output) ?? selected?.outputs[0];
  const videoPath =
    selected?.agent.operation === "edit" ? path : editor?.outputs[0];
  const isIdea =
    selected?.agent.operation === "ideas" || path?.endsWith("/ideas");
  const [brief, setBrief] = useState("");
  const [script, write] = useState("");
  const [clip, attach] = useState<File>();
  const [status, setStatus] = useState<"writing" | "rendering" | "saving">();
  const [fraction, progress] = useState(0);
  const [error, fail] = useState("");
  const [notice, announce] = useState("");
  const [queued, remember] = useState<{
    id: string;
    path: string;
    text: string;
  }>();
  const [video, show] = useState<{ src: string; title: string; ext: string }>();
  const active = useRef<AbortController>(undefined);
  const dialog = useRef<HTMLDialogElement>(null);
  const file = useRef<HTMLInputElement>(null);
  const lines = (script.trim() || brief)
    .split(/\n/)
    .map((t) => t.trim())
    .filter(Boolean);
  const text = lines.join("\n\n");
  const delivered = queued?.text === text && queued.path === path;
  const busy = !!status;

  useEffect(() => {
    const el = dialog.current!;
    el.showModal();
    return () => {
      active.current?.abort();
      el.close();
    };
  }, []);
  useEffect(
    () => () => {
      if (video) URL.revokeObjectURL(video.src);
    },
    [video],
  );

  function reset() {
    show(undefined);
    fail("");
    announce("");
  }
  function cancel() {
    active.current?.abort();
    active.current = undefined;
    setStatus(undefined);
  }
  async function perform(kind: "writing" | "rendering") {
    if (active.current) return;
    const controller = new AbortController();
    const { signal } = controller;
    active.current = controller;
    setStatus(kind);
    reset();
    progress(0);
    try {
      if (kind === "writing") {
        const response = await fetch("/api/visitor-script", {
          method: "POST",
          signal,
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            brief: brief.trim(),
            instructions: selected.agent.instructions.slice(0, 500),
            stage: isIdea ? "idea" : "script",
          }),
        });
        const result = await response.json().catch(() => null);
        if (!response.ok)
          throw Error(result?.error ?? "Text generation unavailable.");
        const data = visitorOutput.safeParse(result);
        if (!data.success) throw Error("No usable lines returned.");
        signal.throwIfAborted();
        write(data.data.lines.join("\n"));
        announce("Draft ready. Edit the lines or render them now.");
      } else {
        const blob = await renderVisitorVideo(lines, progress, signal, clip);
        signal.throwIfAborted();
        const ext = blob.type.startsWith("video/webm") ? "webm" : "mp4";
        show({ src: URL.createObjectURL(blob), title: lines[0], ext });
        if (videoPath) {
          setStatus("saving");
          await saveGuestVideo(
            snapshot,
            blob,
            "# " + text,
            videoPath,
            delivered ? [queued.id] : undefined,
          );
          announce("Video saved in " + channel(videoPath) + " in this tab.");
        } else announce("Video ready. Download it before closing this window.");
      }
    } catch (e) {
      if (!signal.aborted)
        fail(
          (e instanceof Error ? e.message : "This run failed.") +
            (kind === "writing"
              ? " Write your own lines below to keep going."
              : ""),
        );
    } finally {
      if (active.current === controller) {
        active.current = undefined;
        setStatus(undefined);
      }
    }
  }
  function send() {
    const change = guestActions(snapshot);
    if (!change || !path || delivered) return;
    const id = crypto.randomUUID();
    try {
      change({
        action: "create",
        factory: selected.factory.id,
        id,
        path,
        text,
      });
      remember({ id, path, text });
      fail("");
      announce("Text sent to " + channel(path) + " in this tab.");
    } catch (e) {
      fail(e instanceof Error ? e.message : "Could not save the task.");
    }
  }
  return (
    <dialog
      ref={dialog}
      className="visitor-run"
      aria-labelledby="run-title"
      onCancel={close}
      onKeyDown={(e) => e.stopPropagation()}
      onClick={(e) => {
        if (e.target === e.currentTarget) close();
      }}
    >
      <header>
        <Clapperboard aria-hidden size={19} />
        <strong id="run-title">Create a video</strong>
        <button aria-label="Close video creator" onClick={close}>
          <X />
        </button>
      </header>
      <div className="vr-grid">
        <fieldset disabled={busy}>
          <label>
            Agent instructions
            <select
              value={selected?.key ?? ""}
              onChange={(e) => {
                pick(e.target.value);
                setOutput("");
                reset();
              }}
            >
              {!options.length && (
                <option value="">
                  Add an eve or Droid agent to draft with AI
                </option>
              )}
              {options.map(({ agent, factory, key }) => (
                <option value={key} key={key}>
                  {agent.name} · {agent.kind === "eve" ? "eve" : "Droid"} ·{" "}
                  {factory.name}
                </option>
              ))}
            </select>
          </label>
          {selected?.agent.instructions && (
            <details>
              <summary>View instructions sent with your brief</summary>
              <p>{selected.agent.instructions.slice(0, 500)}</p>
            </details>
          )}
          <label>
            Video brief
            <textarea
              rows={2}
              value={brief}
              maxLength={700}
              placeholder="Describe your idea, or type a title to render right away."
              onChange={(e) => {
                setBrief(e.target.value);
                reset();
              }}
            />
          </label>
          <button
            className="vr-ai"
            disabled={!brief.trim() || !selected}
            onClick={() => perform("writing")}
          >
            <Sparkles />{" "}
            {status === "writing"
              ? "Writing…"
              : (script ? "Redraft" : "Draft") +
                (isIdea ? " idea" : " script") +
                " with AI"}
          </button>
          <small>
            Shared AI limit · 20 drafts per day. Only the brief and instructions
            go to OpenAI. Private workers stay off.
          </small>
          <label>
            On-screen text
            <textarea
              rows={5}
              value={script}
              placeholder="One scene per line, up to 10. Leave blank to use the brief."
              maxLength={1500}
              onChange={(e) => {
                write(e.target.value);
                reset();
              }}
            />
          </label>
          <div className="vr-row">
            <input
              type="file"
              hidden
              ref={file}
              accept="video/*"
              onChange={(e) => {
                attach(e.target.files?.[0]);
                e.target.value = "";
                reset();
              }}
            />
            <button
              className="vr-clip"
              onClick={() => {
                if (clip) {
                  attach(undefined);
                  reset();
                } else file.current?.click();
              }}
            >
              {clip ? <X /> : <Paperclip />}
              <span>{clip ? "Remove " + clip.name : "Add a clip"}</span>
            </button>
            <small>
              {clip ? "First 20s · center crop" : "Optional · stays local"}
            </small>
          </div>
          {path && (
            <div className="vr-row">
              {selected.outputs.length > 1 ? (
                <select
                  aria-label="Text output channel"
                  value={path}
                  onChange={(e) => setOutput(e.target.value)}
                >
                  {selected.outputs.map((p) => (
                    <option key={p} value={p}>
                      {channel(p)}
                    </option>
                  ))}
                </select>
              ) : null}
              <button
                disabled={!text || delivered || !guestActions(snapshot)}
                onClick={send}
              >
                {delivered ? "Text sent" : "Send text"} <ArrowRight />{" "}
                {channel(path)}
              </button>
            </div>
          )}
        </fieldset>
        <section aria-label="Video preview">
          <div className="vr-stage">
            {video ? (
              <VideoPlayer
                key={video.src}
                src={video.src}
                title={video.title}
                autoPlay
              />
            ) : (
              <div className="vr-cover">
                <span>FACTORY FLOOR</span>
                <strong>{lines[0] || "Your opening line"}</strong>
                <span>
                  {lines.length
                    ? lines.length + (lines.length === 1 ? " scene" : " scenes")
                    : "9:16 · Portrait"}
                </span>
              </div>
            )}
          </div>
          {error && <p role="alert">{error}</p>}
          {notice && <p role="status">{notice}</p>}
          {busy ? (
            <div className="vr-row">
              {status === "rendering" && (
                <progress
                  value={fraction}
                  max={1}
                  aria-label="Rendering video"
                />
              )}
              <b>
                {status === "writing"
                  ? "Drafting…"
                  : status === "saving"
                    ? "Saving…"
                    : Math.floor(fraction * 100) + "%"}
              </b>
              {status !== "saving" && <button onClick={cancel}>Cancel</button>}
            </div>
          ) : video ? (
            <a
              className="vr-primary"
              href={video.src}
              download={"factory-floor." + video.ext}
            >
              <Download />
              Download {video.ext.toUpperCase()}
            </a>
          ) : (
            <button
              className="vr-primary"
              disabled={!lines.length || lines.length > 10}
              onClick={() => perform("rendering")}
            >
              <Play fill="currentColor" />
              Render video
            </button>
          )}
          {!video && (
            <small>
              {lines.length > 10
                ? "Use 10 lines or fewer."
                : "Browser render · 720 × 1280 · Keep this tab visible."}
            </small>
          )}
        </section>
      </div>
    </dialog>
  );
}

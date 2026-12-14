"use client";

import { useState, useEffect, useCallback, useRef } from "react";
import {
  ReactFlowProvider,
  useReactFlow,
  type XYPosition,
} from "@xyflow/react";
import {
  Factory as FactoryIcon,
  Layers,
  PanelLeft,
  ChevronRight,
  ChevronDown,
  Plus,
  MousePointer2,
  Hand,
  Square,
  CircleDot,
  Waypoints,
  StickyNote,
  Type,
  Pencil,
  Undo2,
  Redo2,
  Check,
  CloudUpload,
  X,
} from "lucide-react";
import { VisitorRun } from "@/components/visitor-run";
import { VisitorLibrary } from "@/components/visitor-library";
import { DemoRun } from "@/components/demo-run";
import { useGuest, guestFactories, saveDrawing } from "@/lib/workspace";
import { useGuestTasks } from "@/lib/guest-tasks";
import { Canvas, type Mode } from "@/components/canvas";
import { VideoProvider } from "@/components/video-player";
import { Runtime, RuntimeProvider } from "@/components/runtime";
import { AgentPicker } from "@/components/personal";
import { Inspector } from "@/components/inspector";
import {
  StationList,
  stationMime,
  type Reusable,
} from "@/components/station-list";
import { placeAgent } from "@/lib/reuse";
import {
  connect,
  displayName,
  emptyFactory,
  newId,
  remove,
  slug,
  type Agent,
  type Factory,
  type Station,
} from "@/lib/factory";
import { content } from "@/lib/content";
import { useBoard } from "@/components/use-board";
import {
  ConnectFactory,
  type LinkRequest,
} from "@/components/overview/connect";
import { Overview } from "@/components/overview";
import { summarize } from "@/lib/live";
import { useOrb } from "@/components/orb/use-orb";

const tools = [
  ["select", MousePointer2, "Select", "V"],
  ["pan", Hand, "Pan", "H"],
  ["channel", Square, "Channel", "C"],
  ["agent", CircleDot, "Agent", "A"],
  ["wire", Waypoints, "Connect", "W"],
  ["note", StickyNote, "Sticky note", "N"],
  ["text", Type, "Text", "T"],
  ["pen", Pencil, "Pen", "P"],
] as const;
type Choice = { writing?: boolean; id: string; tool?: number; task?: string };
type Props = {
  board: ReturnType<typeof useBoard>;
  initial: Factory;
  list: Factory[];
  switchTo: (f: Factory, path?: string) => void;
  overview: () => void;
  focus?: Choice;
  reviewError?: string;
  saved: (f: Factory) => void;
  offline: boolean;
  loadError: string;
};

export default function Floor() {
  const guest = useGuest();
  const [list, setList] = useState<Factory[]>(() => [content()]);
  const [all, setAll] = useState(false);
  const [focus, setFocus] = useState<Choice>();
  const [review, setReview] = useState<string>();
  const [reviewError, setReviewError] = useState("");
  useEffect(() => {
    if (!review) return;
    const timeout = setTimeout(() => {
      setReview(undefined);
      setReviewError("Board timed out. Reload to open the linked task.");
    }, 12000);
    return () => clearTimeout(timeout);
  }, [review]);
  const [active, setActive] = useState("content");
  const [offline, setOffline] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  useEffect(() => {
    let ignore = false;
    // Don't leave the whole editor waiting on a slow Board connection.
    const request = new AbortController();
    const timeout = setTimeout(() => request.abort(), 12000);
    (guest
      ? Promise.resolve().then(() => ({
          factories: guestFactories(),
          offline: true,
        }))
      : fetch("/api/factories", { signal: request.signal }).then((r) =>
          r.json(),
        )
    )
      .then((data) => {
        if (ignore) return;
        if (data.error) throw Error(data.error);
        const factories: Factory[] = data.factories;
        setList([
          factories.find((f) => f.id === "content") ?? content(),
          ...factories.filter((f) => f.id !== "content"),
        ]);
        setOffline(data.offline);
        const query = new URLSearchParams(window.location.search);
        const task = query.get("task") ?? query.get("review");
        if (task) setReview(task);
        const previous = guest
          ? (sessionStorage.getItem("guest-active") ?? "editing")
          : localStorage.getItem("factory-floor");
        if (previous && factories.some((f) => f.id === previous))
          setActive(previous);
      })
      .catch(() => {
        if (!ignore)
          setError(
            request.signal.aborted
              ? "Board timed out. Showing the starter drawing with autosave paused."
              : "Saved drawings unavailable. Check your Vercel login. Autosave paused.",
          );
      })
      .finally(() => {
        clearTimeout(timeout);
        if (!ignore) setLoading(false);
      });
    return () => {
      ignore = true;
      clearTimeout(timeout);
      request.abort();
    };
  }, [guest]);
  const liveBoard = useBoard(loading || guest ? [] : list, active);
  const guestSnapshot = useGuestTasks(guest, list);
  const board = guest
    ? { snapshot: guestSnapshot, signal: "In this tab" }
    : liveBoard;
  const saved = useCallback(
    (f: Factory) =>
      setList((prev) =>
        prev.some((v) => v.id === f.id)
          ? prev.map((v) => (v.id === f.id ? f : v))
          : [...prev, f],
      ),
    [],
  );
  const switchTo = (f: Factory, path?: string) => {
    setAll(false);
    const channel = f.nodes.find(
      (n) => n.type === "channel" && n.path === path,
    );
    setFocus(channel && { id: channel.id });
    setReviewError("");
    saved(f);
    if (guest) sessionStorage.setItem("guest-active", f.id);
    else localStorage.setItem("factory-floor", f.id);
    setActive(f.id);
  };
  // Resolve links against the owning editor's own snapshot before mounting its
  // canvas. Never infer a different actionable task from a missing review ID.
  if (review && board.signal !== "Connecting") {
    const task = board.snapshot.tasks.find((t) => t.id === review);
    const f =
      task &&
      list.find((f) =>
        f.nodes.some((n) => n.type === "channel" && n.path === task.path),
      );
    if (f && task) {
      const channel = f.nodes.find(
        (n) => n.type === "channel" && n.path === task.path,
      )!;
      setActive(f.id);
      setFocus({ id: channel.id, task: task.id });
    } else {
      setReviewError(
        board.signal === "Live"
          ? "The linked task is unavailable in this editor."
          : "Board is unavailable. Reload to open the linked task.",
      );
    }
    setReview(undefined);
  }
  if (loading || review)
    return (
      <main className="loading">
        <FactoryIcon /> Opening Factory Floor…
      </main>
    );
  const current = list.find((f) => f.id === active)!;
  if (all)
    return (
      <ReactFlowProvider>
        <Overview
          board={board}
          list={list.filter((f) => f.revision)}
          current={current}
          open={switchTo}
          offline={offline}
        />
      </ReactFlowProvider>
    );
  return (
    <ReactFlowProvider key={active}>
      <RuntimeProvider localOnly={guest}>
        <VideoProvider>
          <Editor
            board={board}
            initial={current}
            overview={() => setAll(true)}
            focus={focus}
            reviewError={reviewError}
            list={list}
            saved={saved}
            switchTo={switchTo}
            offline={offline}
            loadError={error}
          />
        </VideoProvider>
      </RuntimeProvider>
    </ReactFlowProvider>
  );
}

function Editor({
  board,
  initial,
  list,
  saved,
  switchTo,
  overview,
  focus,
  reviewError,
  offline,
  loadError,
}: Props) {
  const guest = useGuest();
  const [library, viewLibrary] = useState(false);
  const [visitorRun, runVisitor] = useState<{ agent?: Agent }>();
  const [showRun, show] = useState(false);
  const [f, setF] = useState(initial);
  const flow = useReactFlow();
  const boardRef = useRef<HTMLDivElement>(null);
  const dragged = useRef<Reusable | undefined>(undefined);
  const others = list.filter((v) => v.id !== f.id && v.revision);
  function reuse(n: Reusable, clientX: number, clientY: number) {
    if (locked) return;
    const { x, y } = flow.screenToFlowPosition({ x: clientX, y: clientY });
    const id = newId();
    const next =
      n.type === "agent"
        ? placeAgent(f, n, id, x, y)
        : { ...f, nodes: [...f.nodes, { ...n, id, x, y }] };
    change(next);
    choose("select");
    notify(
      displayName(n) +
        (n.type === "channel"
          ? " · Same live queue"
          : " · Connect a channel to get started"),
    );
  }
  const [past, setPast] = useState<Factory[]>([]),
    [future, setFuture] = useState<Factory[]>([]);
  const [choice, select] = useState<Choice | undefined>(focus);
  const [picker, pick] = useState<XYPosition>();
  const [mode, setMode] = useState<Mode>("select");
  const [collapsed, collapse] = useState(() => window.innerWidth <= 910);
  const [link, setLink] = useState<LinkRequest>();
  const [newName, creating] = useState<string>();

  const [message, notify] = useState(reviewError ?? "");
  const [saveError, fail] = useState("");
  const [saving, setSaving] = useState(false);
  const [dirty, mark] = useState(initial.id !== "content" && !initial.revision);
  const { snapshot: report, signal } = board;
  const orb = useOrb({
    guest,
    f,
    mode,
    selected: choice?.id,
    choose: setMode,
    commit,
    undo,
    snapshot: report,
  });
  const { locked, thinking } = orb;
  const pending = useRef(false);
  const edit = useRef(0);
  const queues = summarize(f, report).queues;
  const agents = f.nodes.filter((n) => n.type === "agent");
  function inspect(id?: string, tool?: number, task?: string) {
    if (locked) return;
    if (window.innerWidth <= 910) collapse(true);
    if (mode === "wire" && id) {
      if (choice && choice.id !== id) {
        wire(choice.id, id);
        return;
      }
      select({ id });
      return;
    }
    if (id && mode === "select" && tool === undefined && !task)
      orb.targetClick(id);
    select(id ? { id, tool, task } : undefined);
  }
  function change(next: Factory, group = false) {
    if (locked || next === f) return;
    commit(next, group);
  }
  function commit(next: Factory, group = false, previous = f) {
    if (!group) setPast((p) => [...p.slice(-59), previous]);
    setF((current) => ({ ...next, revision: current.revision }));
    edit.current++;
    mark(true);
    setFuture([]);
    fail("");
  }
  function undo(back: boolean) {
    const stack = back ? past : future;
    const target = stack.at(-1);
    if (!target || locked) return;
    orb.undoEdit();
    (back ? setPast : setFuture)(stack.slice(0, -1));
    (back ? setFuture : setPast)((p) => [...p, f]);
    setF({ ...target, revision: f.revision });
    select(undefined);
    edit.current++;
    mark(true);
    fail("");
  }
  const save = useCallback(async () => {
    if (pending.current || (!dirty && f.revision)) return;
    const version = edit.current;
    pending.current = true;
    setSaving(true);
    fail("");
    try {
      const data = await saveDrawing(f, guest);
      saved(data);
      setF((current) => ({ ...current, revision: data.revision }));
      if (version === edit.current) mark(false);
    } catch (e) {
      fail(e instanceof Error ? e.message : "Could not save.");
    } finally {
      pending.current = false;
      setSaving(false);
    }
  }, [f, dirty, saved, guest]);
  useEffect(() => {
    if (!dirty || saving || saveError || loadError) return;
    const timer = setTimeout(save, 1100);
    return () => clearTimeout(timer);
  }, [save, dirty, saving, saveError, loadError]);
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);
  useEffect(() => {
    if (message) {
      const t = setTimeout(() => notify(""), 3800);
      return () => clearTimeout(t);
    }
  }, [message]);
  function discard() {
    if (choice) {
      change(remove(f, choice.id));
      select(undefined);
    }
  }
  function choose(m: Mode) {
    if (locked) return;
    select(undefined);
    setMode(m);
  }
  function wire(a: string, b: string) {
    const next = connect(f, a, b);
    if (next === f) {
      notify("Connect an agent and a queue only once per direction.");
      return;
    }
    change(next);
    choose("select");
  }
  function add(n: Station) {
    change({ ...f, nodes: [...f.nodes, n] });
    choose("select");
    if (n.type !== "doodle") select({ id: n.id });
  }
  const writing = useRef(false);
  const [draft, setDraft] = useState<Station>();
  function beginWriting(id: string) {
    writing.current = false;
    select({ id, writing: true });
  }
  function write(id: string, text: string) {
    const node = draft ?? f.nodes.find((n) => n.id === id);
    if (!node || (node.type !== "text" && node.type !== "note")) return;
    const next = { ...node, text };
    change(
      {
        ...f,
        nodes: draft
          ? [...f.nodes, next]
          : f.nodes.map((n) => (n.id === id ? next : n)),
      },
      writing.current,
    );
    writing.current = true;
    setDraft(undefined);
  }
  function finishWriting(id: string) {
    setDraft(undefined);
    const node = f.nodes.find((n) => n.id === id);
    const empty = node && "text" in node && !node.text.trim();
    if (empty) change(remove(f, id), true);
    select((current) =>
      current?.id === id ? (empty || !node ? undefined : { id }) : current,
    );
  }
  function place({ x, y }: XYPosition, tool: Mode = mode) {
    const id = newId();
    const index = f.nodes.filter((n) => n.type === tool).length + 1;
    if (tool === "agent") pick({ x, y });
    if (tool === "channel") {
      let i = index;
      const prefix =
        "factory/" +
        (f.id === "editing" ? "content/editing" : f.id) +
        "/queue-";
      while (f.nodes.some((n) => n.type === "channel" && n.path === prefix + i))
        i++;
      add({ id, type: "channel", path: prefix + i, x, y });
    }
    if (tool === "text" || tool === "note") {
      choose("select");
      setDraft({ id, type: tool, text: "", x, y, anchored: tool === "text" });
      beginWriting(id);
    }
  }
  function dismiss() {
    orb.dismiss();
    creating(undefined);
    select(undefined);
    setMode("select");
  }
  useEffect(() => {
    function key(e: KeyboardEvent) {
      if (picker || link || document.querySelector(".watch-dialog[open]"))
        return;
      const k = e.key.toLowerCase();
      if (k === "escape") {
        dismiss();
        return;
      }
      if (
        e.target instanceof HTMLElement &&
        e.target.closest("input,textarea,select,[contenteditable]")
      )
        return;
      if (newName !== undefined || thinking) return;
      if (e.metaKey || e.ctrlKey) {
        if (k === "z") {
          e.preventDefault();
          undo(!e.shiftKey);
        }
        if (k === "s") {
          e.preventDefault();
          save();
        }
        if (k === "k") {
          e.preventDefault();
          orb.keyboard();
        }
        return;
      }
      if (
        k === "enter" &&
        choice &&
        f.nodes.some((n) => n.id === choice.id && "text" in n)
      ) {
        e.preventDefault();
        beginWriting(choice.id);
        return;
      }
      if (k === "delete" || k === "backspace") discard();
      const m = tools.find((t) => t[3].toLowerCase() === k);
      if (m) choose(m[0]);
    }
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  });
  const changeFactory = (factory?: Factory, path?: string) => {
    if (dirty || saving) {
      notify("Finish saving before switching factories.");
      return;
    }
    if (factory) switchTo(factory, path);
    else if (list.some((v) => v.revision)) overview();
    else notify("Save a factory to view it on Board.");
  };
  function share(request: LinkRequest) {
    if (dirty || saving || !f.revision || loadError)
      return notify("Save your drawing before sharing a channel.");
    setLink(request);
  }
  const problem = message || saveError || loadError;
  const help =
    mode === "wire"
      ? choice
        ? "Click the destination"
        : "Select a source, then a destination · or drag between ports"
      : mode === "pen"
        ? "Draw anywhere · Esc to finish"
        : ["select", "pan"].includes(mode)
          ? ""
          : "Click the canvas to add " + mode;
  return (
    <main className={collapsed ? "workspace collapsed" : "workspace"}>
      {!collapsed && (
        <aside className="sidebar">
          <header>
            <FactoryIcon size={23} />
            <b>Factory Floor</b>
            <button title="Collapse sidebar" onClick={() => collapse(true)}>
              <PanelLeft />
            </button>
          </header>
          <StationList
            f={f}
            others={others}
            selected={choice?.id}
            queues={queues}
            avatars={report.avatars}
            inspect={inspect}
            locked={locked}
            drag={(n) => {
              dragged.current = n;
            }}
            insert={(n) => {
              const box = boardRef.current!.getBoundingClientRect();
              reuse(n, box.left + box.width / 2, box.top + box.height / 2);
            }}
          />
          {!guest && (f.id === "content" || f.id === "editing") && (
            <Runtime
              gatewayBlocked={report.tasks.some(
                (t) =>
                  t.state === "failed" &&
                  t.result?.includes("AI Gateway not connected") &&
                  !report.tasks.some(
                    (later) =>
                      later.path === t.path &&
                      later.createdAt > t.createdAt &&
                      later.state === "completed",
                  ),
              )}
              disabled={
                dirty ||
                saving ||
                signal !== "Live" ||
                !!loadError ||
                !f.revision
              }
              notify={notify}
            />
          )}
          <div className="stamp">
            <div>
              <span>DWG</span>
              <b>{f.id}-01</b>
            </div>
            {(f.revision > 0 || agents.length > 0) && (
              <div>
                {f.revision > 0 && (
                  <>
                    <span>REV</span>
                    {f.revision}
                  </>
                )}
                {agents.length > 0 && (
                  <>
                    <span>AGENTS</span>
                    {agents.length}
                  </>
                )}
              </div>
            )}
          </div>
        </aside>
      )}
      <div
        className="board"
        ref={boardRef}
        onDragOver={(e) => {
          if (
            !dragged.current ||
            locked ||
            !e.dataTransfer.types.includes(stationMime)
          )
            return;
          e.preventDefault();
          e.dataTransfer.dropEffect = "copy";
        }}
        onDrop={(e) => {
          const n = dragged.current;
          dragged.current = undefined;
          if (!n || e.dataTransfer.getData(stationMime) !== n.id) return;
          e.preventDefault();
          reuse(n, e.clientX, e.clientY);
        }}
      >
        <Canvas
          notify={notify}
          runGuest={guest ? (agent) => runVisitor({ agent }) : undefined}
          playUnavailable={
            guest
              ? undefined
              : offline
                ? "Run agents on Vercel"
                : dirty || saving || !f.revision || loadError
                  ? "Save the factory before running"
                  : undefined
          }
          others={others}
          open={changeFactory}
          share={share}
          f={
            draft && choice?.id === draft.id
              ? { ...f, nodes: [...f.nodes, draft] }
              : f
          }
          writing={choice?.writing ? choice.id : undefined}
          beginWriting={beginWriting}
          write={write}
          finishWriting={finishWriting}
          snapshot={report}
          selected={choice?.id}
          focus={choice?.id === focus?.id ? focus?.id : undefined}
          mode={mode}
          highlight={orb.highlight}
          locked={locked}
          layer={orb.layer}
          inspect={inspect}
          wire={wire}
          place={place}
          draw={orb.draw}
          drawing={orb.drawing}
          move={(id, p) =>
            change({
              ...f,
              nodes: f.nodes.map((n) => (n.id === id ? { ...n, ...p } : n)),
            })
          }
        />
        <div className="topbar">
          <div className="factory-switch panel flex items-center">
            {collapsed && (
              <button title="Expand sidebar" onClick={() => collapse(false)}>
                <PanelLeft />
              </button>
            )}
            <button
              popoverTarget="factory-menu"
              className="factory-name"
              title={f.name}
            >
              <span>{f.name}</span>
              <ChevronDown />
            </button>
            <div id="factory-menu" popover="auto" className="panel">
              <button
                className="row"
                onClick={(e) => {
                  e.currentTarget.parentElement?.hidePopover();
                  changeFactory();
                }}
              >
                <Layers /> All factories
              </button>
              {list.map((v) => (
                <button
                  key={v.id}
                  className={"row " + (v.id === f.id ? "current" : "")}
                  onClick={(e) => {
                    e.currentTarget.parentElement?.hidePopover();
                    changeFactory(v);
                  }}
                >
                  {v.id === f.id ? <Check /> : <ChevronRight />}
                  {v.name}
                </button>
              ))}
              <button
                className="row create"
                onClick={(e) => {
                  e.currentTarget.parentElement?.hidePopover();
                  creating("");
                }}
              >
                <Plus /> New factory
              </button>
            </div>
          </div>
          <div
            className="tools panel flex items-center"
            role="toolbar"
            aria-label="Drawing tools"
          >
            {tools.map(([m, Icon, label, k]) => (
              <button
                disabled={locked}
                key={m}
                title={label + " (" + k + ")"}
                aria-label={label}
                aria-pressed={mode === m}
                onClick={() => choose(m === mode ? "select" : m)}
              >
                <Icon />
              </button>
            ))}
            <button
              title="Undo"
              disabled={!past.length || locked}
              onClick={() => undo(true)}
            >
              <Undo2 />
            </button>
            <button
              title="Redo"
              disabled={!future.length || locked}
              onClick={() => undo(false)}
            >
              <Redo2 />
            </button>
          </div>
          <div className="sync panel flex items-center">
            {guest ? (
              <button onClick={() => show(true)}>▶ Watch the run</button>
            ) : signal !== "Live" || offline ? (
              <span role="status" className="board-status">
                {offline
                  ? "Local Board"
                  : signal === "Connecting"
                    ? "Connecting…"
                    : "Board offline"}
              </span>
            ) : null}
            <button
              disabled={saving || (!dirty && !!f.revision)}
              title={guest ? "Save in this tab" : "Save revision to Board"}
              onClick={save}
            >
              {!dirty && f.revision ? <Check /> : <CloudUpload />}
              {saving ? "Saving…" : !dirty && f.revision ? "Saved" : "Save"}
            </button>
          </div>
        </div>
        {(problem || help) && (
          <div className="hint panel" role="status">
            {problem || help}
            {loadError && problem === loadError && !dirty && !saving && (
              <button
                className="ml-3 underline"
                onClick={() => window.location.reload()}
              >
                Retry
              </button>
            )}
          </div>
        )}
        {guest && (
          <div className="guest-access panel">
            <button className="create-cut" onClick={() => runVisitor({})}>
              + Create video
            </button>
            <button className="open-cuts" onClick={() => viewLibrary(true)}>
              {f.id === "editing" && (
                <span className="cut-arrow" aria-hidden="true">
                  Watch the finished reel
                  <svg width="62" height="45" viewBox="0 0 62 45" fill="none">
                    <path
                      d="M3 4 C41 -2 58 11 55 39 M45 29 Q52 36 55 41 L61 27"
                      stroke="currentColor"
                      strokeWidth="2.6"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </svg>
                </span>
              )}
              Videos · {report.tasks.filter((t) => t.video).length}
            </button>
            <form action="/" method="get" style={{ display: "inline" }}>
              <button name="owner" value="1">
                Open live factory ↗
              </button>
            </form>
          </div>
        )}
        {guest && library && (
          <VisitorLibrary snapshot={report} close={() => viewLibrary(false)} />
        )}
        {guest && visitorRun && (
          <VisitorRun
            snapshot={report}
            factories={[f, ...others]}
            initialAgent={visitorRun.agent}
            close={() => runVisitor(undefined)}
          />
        )}
        {showRun && <DemoRun close={() => show(false)} />}
        {orb.dock}
      </div>
      {choice &&
        mode !== "wire" &&
        !choice.writing &&
        !f.nodes.some(
          (n) =>
            n.id === choice.id && ["note", "text", "doodle"].includes(n.type),
        ) && (
          <Inspector
            key={choice.id}
            f={f}
            id={choice.id}
            tool={choice.tool}
            task={choice.task}
            snapshot={report}

            status={signal}
            inspect={inspect}
            change={change}
            share={(path) => share({ path })}
            discard={discard}
          />
        )}
      {picker && (
        <AgentPicker
          {...picker}
          list={[f, ...others]}
          f={f}
          snapshot={report}
          close={() => {
            pick(undefined);
            choose("select");
          }}
          change={(next) => {
            change(next);
            choose("select");
            pick(undefined);
            select({ id: next.nodes.at(-1)!.id });
          }}
        />
      )}
      {link && (
        <ConnectFactory
          request={link}
          list={list}
          source={f}
          close={() => setLink(undefined)}
          open={changeFactory}
        />
      )}
      {newName !== undefined && (
        <div
          className="overlay"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) creating(undefined);
          }}
        >
          <form
            className="modal panel"
            onSubmit={(e) => {
              e.preventDefault();
              changeFactory(emptyFactory(newName.trim()));
            }}
          >
            <header>
              New factory
              <button type="button" onClick={() => creating(undefined)}>
                <X />
              </button>
            </header>
            <label>
              Factory name
              <input
                autoFocus
                placeholder="Sales follow-ups"
                maxLength={70}
                value={newName}
                onChange={(e) => creating(e.target.value)}
              />
            </label>
            {slug(newName) && <p>factory/{slug(newName)}/config</p>}
            <button
              className="primary"
              disabled={
                !slug(newName) ||
                list.some((v) => v.id === slug(newName)) ||
                dirty ||
                saving
              }
            >
              Create factory
            </button>
          </form>
        </div>
      )}
    </main>
  );
}

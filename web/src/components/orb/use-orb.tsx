import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { ArrowUp, Keyboard, MessageCircle } from "lucide-react";
import { useReactFlow, type XYPosition } from "@xyflow/react";
import {
  context,
  plan,
  applyPlan,
  scheduleCommand,
  deletionQuestion,
  type Plan,
} from "@/lib/voice/changes";
import { guestCommand } from "@/lib/voice/guest-command";
import { decision, startVoice, type Phase } from "@/lib/voice/realtime";
import { renderSketch, sketch } from "@/lib/voice/sketch";
import { displayName, type Factory, type Station } from "@/lib/factory";
import type { Snapshot } from "@/lib/live";
import type { Mode } from "../canvas";
import { Layer, type Pin } from "./layer";
import "./orb.css";

type Props = {
  guest?: boolean;
  f: Factory;
  mode: Mode;
  selected?: string;
  choose: (m: Mode) => void;
  commit: (next: Factory, group?: boolean, previous?: Factory) => void;
  undo: (back: boolean) => void;
  snapshot: Snapshot;
};
type Edit = ReturnType<typeof applyPlan> & { pin?: string };
function withStatus(f: Factory, id: string, status: Pin["status"]): Factory {
  return {
    ...f,
    comments: f.comments?.map((pin) =>
      pin.id === id ? { ...pin, status } : pin,
    ),
  };
}
function location(f: Factory, id: string) {
  const a = f.nodes.find((n) => n.id === id);
  if (a) return { x: a.x + 18, y: a.y + 18 };
  const e = f.edges.find((e) => e.id === id);
  const from = f.nodes.find((n) => n.id === e?.source),
    to = f.nodes.find((n) => n.id === e?.target);
  if (from && to) return { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 };
}

export function useOrb({
  guest = false,
  f,
  mode,
  selected,
  choose,
  commit,
  undo,
  snapshot,
}: Props) {
  const flow = useReactFlow();
  const [pending, confirm] = useState<Edit>();
  const [toast, notify] = useState<Edit>();
  const current =
    toast?.factory.nodes === f.nodes && toast.factory.edges === f.edges
      ? toast
      : undefined;
  const live = useRef(snapshot);
  useLayoutEffect(() => {
    live.current = snapshot;
  }, [snapshot]);
  const [phase, setPhase] = useState<Phase>("idle");
  const [voiceOn, setVoiceOn] = useState(false);
  const [typing, type] = useState(false);
  const [command, write] = useState("");
  const [heard, hear] = useState("");
  const [reply, say] = useState("");
  const [cursor, point] = useState<XYPosition>();
  const [ring, signal] = useState<{
    id: string;
    time: number;
    label: string;
  }>();
  const [fresh, mark] = useState<string>();
  const pearl = useRef<HTMLButtonElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const voice = useRef<ReturnType<typeof startVoice>>(undefined);
  const request = useRef<AbortController>(undefined);
  const history = useRef<string[]>([]);
  const pointers = useRef<string[]>([]);
  const waiting = useRef<{ text: string; pin?: string; expires: number }>(
    undefined,
  );
  const timezone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;
  const started = useRef(0);
  const sketchCenter = useRef<XYPosition>(undefined);
  const active = phase !== "idle";
  const busy = active || !!pending;
  const locked = !!pending || (phase === "thinking" && !current);
  const firstTarget = useRef<string>(undefined);
  const inFlightInk = useRef(false);
  const turnInk = useRef(false);
  const drawing =
    fresh && f.nodes.some((n) => n.id === fresh) ? sketch(f, fresh) : undefined;
  const remember = (text: string) => {
    history.current = [...history.current.slice(-9), text.slice(0, 1800)];
  };
  useEffect(
    () => () => {
      voice.current?.close();
      request.current?.abort();
    },
    [],
  );
  useEffect(() => {
    if (typing) input.current?.focus();
  }, [typing]);
  useEffect(() => {
    if (!fresh) return;
    const timer = setTimeout(() => mark(undefined), 45000);
    return () => clearTimeout(timer);
  }, [fresh]);
  useEffect(() => {
    if (busy || (!reply && !heard)) return;
    const timer = setTimeout(() => {
      waiting.current = undefined;
      say("");
      hear("");
      point(undefined);
    }, 9000);
    return () => clearTimeout(timer);
  }, [busy, reply, heard]);
  useEffect(() => {
    if (phase !== "listening" || pending) return;
    let last = "",
      timer: ReturnType<typeof setTimeout>;

    function capture(e: Event) {
      if (!(e.target instanceof Element)) return;
      const target = e as PointerEvent;
      const selector = ".react-flow__node, [data-station]";
      const id = (
        e.target.closest<HTMLElement>(selector) ??
        (e.target.closest(".sketch")
          ? document
              .elementsFromPoint(target.clientX, target.clientY)
              .find(
                (el): el is HTMLElement =>
                  el instanceof HTMLElement && el.matches(selector),
              )
          : undefined)
      )?.dataset;
      const n = f.nodes.find((n) => n.id === (id?.id ?? id?.station));
      const action =
        e.type === "pointerdown"
          ? "pointed at"
          : e.type === "click"
            ? "selected"
            : "hovered over";
      if (!n || last === n.id + action) return;
      clearTimeout(timer);
      const record = () => {
        last = n.id + action;
        const time = performance.now();
        firstTarget.current ??= n.id;
        const label = n.id === firstTarget.current ? "this" : "here";
        pointers.current.push(
          `"${label}" = ${n.type} ${displayName(n)} (id ${n.id}), ${action} at ${((time - started.current) / 1000).toFixed(2)}s`,
        );
        signal({ id: n.id, label, time });
      };
      if (e.type === "pointerover") timer = setTimeout(record, 110);
      else record();
    }
    const events = ["pointerover", "pointerdown", "click"];
    events.forEach((k) => document.addEventListener(k, capture, true));
    return () => {
      clearTimeout(timer);
      events.forEach((k) => document.removeEventListener(k, capture, true));
    };
  }, [phase, pending, f.nodes]);

  useEffect(() => {
    if (!current) return;
    const targets = [...current.touched]
      .map((id) => location(current.factory, id))
      .filter((p): p is XYPosition => !!p);
    const timers = targets
      .slice(0, 5)
      .map((p, i) => setTimeout(() => point(p), i * 530));
    timers.push(
      setTimeout(() => {
        notify(undefined);
        point(undefined);
      }, 5500),
    );
    return () => timers.forEach(clearTimeout);
  }, [current]);

  function apply(edit: Edit, base: Factory, spoken = false) {
    const next = edit.pin
      ? withStatus(edit.factory, edit.pin, "done")
      : edit.factory;
    const before = edit.pin ? withStatus(base, edit.pin, "retry") : base;
    commit(next, false, before);
    notify(edit);
    mark(undefined);
    say("");
    if (!spoken) hear("");
    type(false);
    write("");
    remember("Applied: " + edit.summary);
    const first = [...edit.touched][0] ?? [...edit.removed][0];
    point(location(next, first) ?? location(base, first));
    if (
      edit.touched.size > 1 ||
      next.nodes.some(
        (n) =>
          edit.touched.has(n.id) && !base.nodes.some((old) => old.id === n.id),
      )
    ) {
      setTimeout(
        () =>
          flow.fitView({
            padding: { top: "5%", bottom: "16%", x: "6%" },
            maxZoom: 1.55,
            duration: 300,
          }),
        90,
      );
    }
    return edit.summary;
  }
  function answer(text: string) {
    if (!pending) return;
    const yes = decision(text);
    if (yes === undefined) {
      say("Delete it? Say or type yes or no.");
      return;
    }
    confirm(undefined);
    type(false);
    write("");
    hear("");
    if (yes) apply(pending, f);
    else {
      if (pending.pin) commit(withStatus(f, pending.pin, "rejected"));
      remember("User canceled the deletion.");
      say("Kept it.");
      point(undefined);
    }
  }
  function dismiss() {
    waiting.current = undefined;
    voice.current?.close();
    request.current?.abort();
    if (pending) answer("no");
    type(false);
    say("");
    hear("");
    point(undefined);
    notify(undefined);
  }
  function present(
    base: Factory,
    p: Plan,
    text: string,
    pin?: string,
    spoken = false,
  ) {
    waiting.current = undefined;
    const ask = (question: string) => {
      if (pin) commit(withStatus(base, pin, "retry"));
      say(question);
      remember("AI: " + question);
      point(undefined);
      return question;
    };
    if (spoken) {
      const daily = scheduleCommand(base, text, selected, timezone());
      if (daily && (selected || !p.changes.length)) p = daily;
    }
    if (!p.changes.length) {
      if (scheduleCommand(base, text)) {
        waiting.current = { text, pin, expires: Date.now() + 9000 };
        return ask(p.reply);
      }
      const question = p.reply.split("?")[0].trim();
      return ask(
        question && question.length < 130 && !/approv|confirm/i.test(question)
          ? question + "?"
          : "Which item should I change, and how?",
      );
    }
    const center = sketchCenter.current;
    const additions = p.changes.filter(
      (c) => c.op === "agent" || c.op === "channel",
    );
    if (center && additions.length === 1) additions[0].position = center;
    let edit: Edit;
    try {
      edit = { ...applyPlan(base, p), pin };
    } catch (error) {
      if (
        error instanceof Error &&
        error.message === "Invalid model ID for this agent."
      )
        return ask(
          "That model ID is unavailable here. Which model from the agent’s picker should I use?",
        );
      if (
        p.changes.length === 1 &&
        p.changes[0].op === "schedule" &&
        error instanceof Error
      ) {
        if (error.message === "No change") {
          if (pin) commit(withStatus(base, pin, "done"));
          say("That schedule is already set.");
          return "That schedule is already set.";
        }
        return ask(error.message);
      }
      return ask("Which item should I change, and how?");
    }
    const deleted = base.nodes.filter(
      (n) =>
        edit.removed.has(n.id) && (n.type === "agent" || n.type === "channel"),
    );
    if (!guest && deleted.length && !live.current.now)
      return ask("Could you retry once Board connects?");
    const mentioned = (n: Station) =>
      [displayName(n), n.id].some((name) =>
        text.toLowerCase().includes(name.toLowerCase()),
      ) ||
      (pin?.length
        ? base.comments?.find((p) => p.id === pin)?.nodeId === n.id
        : selected === n.id) ||
      pointers.current.some((p) => p.includes("(id " + n.id + ")"));
    if (deleted.some((n) => !mentioned(n)))
      return ask("Which agent or channel should I remove?");
    const question = deletionQuestion(base, edit.removed, live.current);
    if (question) {
      confirm(edit);
      write("");
      say(question);
      hear("");
      point(location(base, [...edit.removed][0]));
      return question;
    }
    return apply(edit, base, spoken);
  }
  function targetClick(id: string) {
    const followup = waiting.current;
    if (
      !followup ||
      Date.now() > followup.expires ||
      !f.nodes.some((n) => n.id === id && n.type === "agent")
    )
      return;
    const { text, pin } = followup;
    if (pin && !f.comments?.some((c) => c.id === pin)) return;
    const result = scheduleCommand(f, text, id, timezone());
    if (!result) return;
    const base = pin
      ? {
          ...f,
          comments: f.comments?.map((c) =>
            c.id === pin ? { ...c, nodeId: id } : c,
          ),
        }
      : f;
    present(base, result, text, pin);
  }
  function undoEdit() {
    if (current) remember("User undid the last edit.");
    dismiss();
  }
  function references(text: string, pin?: Pin, force = false) {
    const ink =
      force ||
      /sketch|draw|doodle|scribble|\bink\b|handwrit|boceto|dibujo/i.test(text)
        ? sketch(f, fresh ?? selected)
        : undefined;
    sketchCenter.current = ink ? { x: ink.info.x, y: ink.info.y } : undefined;
    return {
      references: JSON.stringify({
        history: history.current,
        selected: pin?.nodeId ?? selected,
        timezone: timezone(),
        pin,
        drawing: ink?.info,
      }),
      image: ink ? renderSketch(ink) : undefined,
    };
  }
  async function run(text: string, base = f, pin?: Pin, force = false) {
    if (!text.trim() || active) return;
    if (pending) {
      answer(text);
      return;
    }
    waiting.current = undefined;
    notify(undefined);
    pointers.current = [];
    choose("select");
    setPhase("thinking");
    hear(force ? "Make it real" : text);
    say("");
    type(false);
    const controller = (request.current = new AbortController());
    try {
      if (guest) {
        const local = guestCommand(
          base,
          text,
          pin ? pin.nodeId : selected,
          timezone(),
        );
        if (!local)
          throw Error(
            "Try “Arrange in a grid”, “Add channel drafts” or “Add a Droid to watch ideas”. AI and voice require owner sign-in.",
          );
        present(base, local, text, pin?.id);
        return;
      }
      if (
        pin?.nodeId &&
        /^(remove|delete) (this|it)( (one|agent|channel|note))?[.!]?$/i.test(
          text,
        ) &&
        base.nodes.some((n) => n.id === pin.nodeId)
      ) {
        present(
          base,
          { reply: "", changes: [{ op: "remove", id: pin.nodeId }] },
          text,
          pin.id,
        );
        return;
      }
      const refs = references(text, pin, force);
      point(pin ?? (force ? drawing?.info : location(base, selected ?? "")));
      const res = await fetch("/api/command", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: controller.signal,
        body: JSON.stringify({ factory: base, command: text, ...refs }),
      });
      const data = await res.json();
      if (!res.ok) throw Error(data.error);
      remember("User: " + text);
      present(base, plan.parse(data.plan), text, pin?.id);
    } catch (e) {
      if (pin) commit(withStatus(base, pin.id, "retry"));
      if (!controller.signal.aborted) {
        say(e instanceof Error ? e.message : "Command unavailable");
        type(!pin && !force);
      }
    } finally {
      setPhase("idle");
    }
  }
  function post(pin: Pin) {
    const next = {
      ...f,
      comments: [
        ...(f.comments ?? []).filter((p) => p.id !== pin.id),
        { ...pin, status: "picked up" as const },
      ],
    };
    commit(next);
    choose("select");
    void run(pin.text.replace(/^@ai\s*/i, "") || "@AI", next, pin);
  }
  function draw(n: Station) {
    if (phase === "listening" || phase === "connecting") turnInk.current = true;
    commit({ ...f, nodes: [...f.nodes, n] });
    mark(n.id);
  }
  // The peer outlives many renders and turns. Resolve every callback against
  // the last committed canvas, including strokes made after the mic opened.
  function handlers() {
    return { f, present, answer, pending, references, drawing };
  }
  const latest = useRef<ReturnType<typeof handlers>>(undefined);
  useLayoutEffect(() => {
    latest.current = handlers();
  });
  function toggle() {
    if (guest) return keyboard();
    if (active) {
      voice.current?.close();
      voice.current = undefined;
      return;
    }
    waiting.current = undefined;
    type(false);
    hear("");
    say("");
    pointers.current = [];
    if (mode !== "pen") choose("select");
    turnInk.current = false;
    notify(undefined);
    let spokenText = "";
    voice.current = startVoice({
      phase: (s) => {
        setPhase(s);
        setVoiceOn(s !== "idle");
        if (s === "idle") voice.current = undefined;
        if (s === "listening") {
          started.current = performance.now();
          pointers.current = [];
          firstTarget.current = undefined;
          signal(undefined);
        }
      },
      level: (scale) =>
        pearl.current?.style.setProperty("--mic-scale", String(scale)),
      heard: hear,
      reply: say,
      error: (message) => {
        say(message);
        type(true);
      },
      inspect: (id) => {
        const { f } = latest.current!;
        const n = f.nodes.find((n) => n.id === id);
        point(location(f, id));
        return n ? displayName(n) : "Unknown node";
      },
      context: (text) => {
        const { f, references, drawing } = latest.current!;
        waiting.current = undefined;
        spokenText = text;
        const { references: refs, image } = references(
          text,
          undefined,
          turnInk.current ||
            (!!drawing &&
              !pointers.current.length &&
              /\b(this|these|that|those|it|esto)\b/i.test(text)),
        );
        turnInk.current = false;
        remember("User: " + text);
        return {
          text: [
            JSON.stringify(context(f, !!image)),
            "Reference data: " + refs,
            "Pointing during this request (in order):",
            ...pointers.current.slice(-32),
            "Current spoken request: " + text,
          ].join("\n"),
          image,
        };
      },
      drawing: () => inFlightInk.current,
      apply: (p) => {
        const live = latest.current!;
        return live.present(live.f, p, spokenText, undefined, true);
      },
      confirm: (text) => {
        const live = latest.current!;
        if (!live.pending) return false;
        live.answer(text);
        return true;
      },
    });
  }
  function keyboard() {
    if (active) return;
    if (guest && !pending) {
      hear("");
      say(
        "Local commands · Try “Arrange in a grid” or “Add channel drafts”. AI and voice require owner sign-in.",
      );
    }
    type(true);
    input.current?.focus();
  }
  const status = {
    idle: guest ? "Type a local command" : "Press to talk",
    connecting: "Connecting…",
    listening: "Listening · pause to send",
    thinking: "Thinking…",
    speaking: "Speaking…",
  }[phase];
  const layer = (
    <Layer
      f={f}
      busy={busy}
      placing={mode === "comment"}
      cursor={current || active || pending ? cursor : undefined}
      ring={ring}
      chip={
        !guest && drawing
          ? { x: drawing.info.x, y: drawing.info.bottom + 10 }
          : undefined
      }
      post={post}
      remove={(id) => {
        if (waiting.current?.pin === id) dismiss();
        commit({ ...f, comments: f.comments?.filter((pin) => pin.id !== id) });
      }}
      make={() =>
        run(
          "Turn my sketch into a real agent or connection. A circle means a new agent. Infer missing labels from the nearest channel.",
          f,
          undefined,
          true,
        )
      }
    />
  );
  const dock = (
    <div className="orb-dock" data-phase={phase}>
      {(heard || reply || active) && (
        <div className="orb-captions" aria-live="polite">
          {heard && <p>“{heard}”</p>}
          {reply && <p>{reply}</p>}
          {active && <small>{status}</small>}
        </div>
      )}
      {current && (
        <div className="orb-toast" role="status">
          <span>{current.summary}</span>
          <button onClick={() => undo(true)}>Undo</button>
        </div>
      )}
      {typing && (
        <form
          className="orb-input panel"
          onSubmit={(e) => {
            e.preventDefault();
            void run(command);
          }}
        >
          <input
            aria-label="Factory command"
            ref={input}
            value={command}
            maxLength={800}
            onChange={(e) => write(e.target.value)}
            placeholder={
              pending
                ? "Type yes or no…"
                : guest
                  ? "Type a local command…"
                  : "Ask AI to change the factory…"
            }
          />
          <button disabled={!command.trim() || active} title="Send command">
            <ArrowUp />
          </button>
        </form>
      )}
      <div className="orb-controls">
        <button
          title="Comment"
          aria-pressed={mode === "comment"}
          disabled={busy}
          onClick={() => choose(mode === "comment" ? "select" : "comment")}
        >
          <MessageCircle />
        </button>
        <button
          ref={pearl}
          className="voice-orb"
          title={phase === "thinking" ? status : active ? "Stop voice" : status}
          disabled={phase === "thinking" && !voiceOn}
          aria-label={
            guest
              ? "Open local commands"
              : active
                ? "Stop voice"
                : "Press to talk"
          }
          aria-pressed={voiceOn}
          onClick={toggle}
        >
          <span />
          <i />
          <i />
          <i />
          <svg viewBox="0 0 72 72" aria-hidden="true">
            <circle
              cx="36"
              cy="36"
              r="34"
              fill="none"
              stroke="white"
              strokeWidth="2.5"
              strokeLinecap="round"
              strokeDasharray="35.6 220"
            />
          </svg>
        </button>
        <button
          title="Type a command (⌘K)"
          aria-pressed={typing}
          disabled={active}
          onClick={() => (typing ? type(false) : keyboard())}
        >
          <Keyboard />
        </button>
      </div>
    </div>
  );
  return {
    layer,
    targetClick,
    dock,
    locked,
    thinking: phase === "thinking" && !current,
    drawing: (value: boolean) => {
      inFlightInk.current = value;
    },
    highlight: current?.touched,
    undoEdit,
    dismiss,
    keyboard,
    draw,
  };
}

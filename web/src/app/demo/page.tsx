"use client";

import { useState } from "react";
import { ReactFlowProvider } from "@xyflow/react";
import { Factory as Mark, Play, RotateCcw, Trash2 } from "lucide-react";
import { Canvas, type Mode } from "@/components/canvas";
import { DemoRun } from "@/components/demo-run";
import { VideoProvider } from "@/components/video-player";
import { RuntimeProvider } from "@/components/runtime";
import { content } from "@/lib/content";
import { blank } from "@/lib/live";
import {
  connect,
  displayName,
  makeAgent,
  newId,
  remove,
  type Station,
} from "@/lib/factory";

function drawing() {
  const f = content();
  for (const n of f.nodes) {
    if (n.type === "agent") n.tools = [];
    if (n.id === "plan" && n.type === "note")
      n.text = "Try it! Drag a node\nor draw a connection.";
  }
  return f;
}
export default function Demo() {
  const [f, set] = useState(drawing);
  const [show, view] = useState(false);
  const [id, pick] = useState<string>();
  const [mode, tool] = useState<Mode>("select");
  const [writing, write] = useState<string>();
  const chosen = f.nodes.find((n) => n.id === id);
  function update(key: string, patch: Partial<Station>) {
    set((prev) => ({
      ...prev,
      nodes: prev.nodes.map((n) =>
        n.id === key ? ({ ...n, ...patch } as Station) : n,
      ),
    }));
  }
  function add(n: Station) {
    set((prev) => ({ ...prev, nodes: [...prev.nodes, n] }));
    tool("select");
    pick(n.id);
    if ("text" in n) write(n.id);
  }
  return (
    <ReactFlowProvider>
      <RuntimeProvider localOnly>
        <VideoProvider>
          <main className="workspace" style={{ flexDirection: "column" }}>
            <header className="public-head">
              <strong>
                <Mark size={20} /> Factory Floor
              </strong>
              <span>Interactive demo · edits stay in this tab</span>
              {/* Full navigation is required for the browser HTTP authentication challenge. */}
              {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
              <a href="/?owner=1">Owner sign in</a>
              <button onClick={() => view(true)}>
                <Play size={15} fill="currentColor" /> Watch the run
              </button>
            </header>
            <div className="board">
              <Canvas
                f={f}
                others={[]}
                notify={() => {}}
                open={() => {}}
                share={() => {}}
                snapshot={blank}
                selected={id}
                mode={mode}
                locked={false}
                layer={null}
                inspect={pick}
                writing={writing}
                beginWriting={write}
                finishWriting={() => write(undefined)}
                write={(key, text) => update(key, { text })}
                place={({ x, y }, kind = mode) => {
                  const key = newId();
                  if (kind === "agent")
                    add(makeAgent(key, "New Droid", "droid", x, y));
                  if (kind === "channel")
                    add({
                      type: "channel",
                      id: key,
                      path: "factory/content/queue-" + (f.nodes.length + 1),
                      x,
                      y,
                    });
                  if (kind === "note" || kind === "text")
                    add({ type: kind, id: key, text: "", x, y });
                }}
                wire={(a, b) => {
                  set((prev) => connect(prev, a, b));
                  tool("select");
                }}
                drawing={() => {}}
                draw={add}
                move={(key, pos) => update(key, pos)}
                playUnavailable="Demo canvas"
              />
              <nav className="panel public-tools">
                {(
                  [
                    "select",
                    "pan",
                    "agent",
                    "channel",
                    "wire",
                    "note",
                    "pen",
                  ] as const
                ).map((m) => (
                  <button
                    key={m}
                    aria-pressed={mode === m}
                    onClick={() => {
                      tool(m);
                      pick(undefined);
                    }}
                  >
                    {m === "wire" ? "Connect" : m}
                  </button>
                ))}
                <button
                  title="Reset drawing"
                  onClick={() => {
                    set(drawing());
                    pick(undefined);
                    tool("select");
                    write(undefined);
                  }}
                >
                  <RotateCcw size={16} />
                </button>
              </nav>
              {id && (
                <section className="panel public-detail">
                  <b>{chosen ? displayName(chosen) : "Connection"}</b>
                  {chosen?.type === "agent" && chosen.kind !== "person" && (
                    <textarea
                      aria-label="Agent instructions"
                      placeholder="Agent instructions"
                      value={chosen.instructions}
                      onChange={(e) =>
                        update(id, { instructions: e.target.value })
                      }
                    />
                  )}
                  <button
                    title="Remove selection"
                    onClick={() => {
                      set(remove(f, id));
                      pick(undefined);
                    }}
                  >
                    <Trash2 size={16} />
                  </button>
                </section>
              )}
            </div>
          </main>
          {show && <DemoRun close={() => view(false)} />}
          <style>{`
 .public-head,.public-tools,.public-detail,.public-head strong,.public-head button{display:flex;align-items:center;gap:10px}
 .public-head{padding:12px 20px;background:#092e61;color:white;font-size:12px;flex-wrap:wrap}
 .public-head strong{font-size:17px}.public-head span{color:#bed7ff}.public-head a{margin-left:auto}
 .public-head button,.public-head button:hover{background:#ffb347;color:#10284c;padding:9px 13px;border-radius:6px;font-weight:bold}
 .public-tools,.public-detail{position:absolute;z-index:6;left:50%;transform:translateX(-50%);padding:5px;max-width:96%;overflow:auto;gap:4px;font-size:12px}
 .public-tools{top:10px}.public-tools button,.public-detail button{padding:7px;text-transform:capitalize}
 .public-tools button[aria-pressed=true]{background:#e8f1ff;color:#103a75;border-radius:4px}
 .public-detail{bottom:48px;padding:10px}.public-detail textarea{width:320px;max-width:46vw;min-height:70px}
 @media(max-width:760px){.public-head span,.public-head a{display:none}.public-head{justify-content:space-between;padding:8px}.public-tools{width:max-content}}
 `}</style>
        </VideoProvider>
      </RuntimeProvider>
    </ReactFlowProvider>
  );
}

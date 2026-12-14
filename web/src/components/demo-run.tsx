"use client";

import { useEffect, useRef, useState } from "react";
import { ArrowUpRight, Check, X } from "lucide-react";

const demoVideoId = "RQet3hF6vXc";

const stages = [
  [
    "Scout",
    "Model launch idea scout",
    "A scheduled Droid searched for people making games with GPT-6.3. It found a physics puzzle where the creator asked for an explanation and got a video walkthrough.",
  ],
  [
    "Approve",
    "Human review · Vercel Board",
    "The idea waited for approval. After a human approved it, the research Droid lacked web access. A manually researched brief kept this run moving.",
  ],
  [
    "Script",
    "Script Droid → Linear",
    "The script Droid turned the brief into a 30-second script and shot list. A recording issue appeared in Linear with a challenge for viewers: where would you put a ramp to land a ball in a cup?",
  ],
  [
    "Record",
    "Linear → Vercel Board",
    "The creator recorded the take and marked the issue done. Board kept the Drive link, and attaching the recording released the editing task.",
  ],
  [
    "Edit",
    "Edit Droid · Vercel Sandbox",
    "The editor transcribed the take, selected personal B-roll and generated an ElevenLabs instrumental. The rendering job produced a vertical video with timed captions.",
  ],
  [
    "Review",
    "42 seconds · 1080 × 1920",
    "The finished H.264 video arrived in the review queue. We checked the MP4 through the factory player and verified its video and audio tracks. Watch the finished cut in Videos.",
  ],
] as const;

export function DemoRun({ close }: { close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [index, select] = useState(0);
  useEffect(() => {
    const element = dialog.current!;
    element.showModal();
    return () => element.close();
  }, []);
  const [, title, detail] = stages[index];
  return (
    <dialog
      ref={dialog}
      className="demo-run"
      aria-labelledby="demo-run-title"
      onCancel={close}
      onClick={(e) => {
        if (e.target === e.currentTarget) close();
      }}
      onKeyDown={(e) => e.stopPropagation()}
    >
      <section>
        <header>
          <div>
            <small>COMPLETED RUN · CONTENT FACTORY</small>
            <h2 id="demo-run-title">Making games with GPT-6.3</h2>
          </div>
          <button aria-label="Close walkthrough" onClick={close}>
            <X />
          </button>
        </header>
        <nav aria-label="Run stages">
          {stages.map(([name], i) => (
            <button
              key={name}
              aria-pressed={i === index}
              onClick={() => select(i)}
            >
              <Check />
              {name}
            </button>
          ))}
        </nav>
        <article aria-live="polite">
          <strong>{title}</strong>
          <p>{detail}</p>
        </article>
        <iframe
          title="Factory Floor product walkthrough"
          src={"https://www.youtube-nocookie.com/embed/" + demoVideoId}
          allowFullScreen
          referrerPolicy="strict-origin-when-cross-origin"
        />
        <a
          href={"https://youtu.be/" + demoVideoId}
          target="_blank"
          rel="noopener noreferrer"
        >
          Watch the product walkthrough on YouTube <ArrowUpRight size={15} />
        </a>
      </section>
      <style>{`
        dialog.demo-run { margin:auto; width:min(690px,94vw); max-height:92dvh; overflow:auto; padding:0; background:var(--rail);color:var(--ink);border:1px solid var(--soft);border-radius:12px;box-shadow:0 20px 80px #00163099 }
        .demo-run::backdrop { background:#031631ab;backdrop-filter:blur(5px) }
        .demo-run section { padding:clamp(14px,3vw,24px) }
        .demo-run header { display:flex;justify-content:space-between;align-items:flex-start;gap:12px }
        .demo-run small { color:var(--green);letter-spacing:.09em }
        .demo-run h2 { font-size:clamp(17px,3vw,22px);font-weight:600;margin:4px 0 16px }
        .demo-run nav { display:grid;grid-template-columns:repeat(6,1fr);gap:4px }
        .demo-run button { border:1px solid var(--line);border-radius:4px;padding:8px 4px;font-size:12px;gap:4px }
        .demo-run header button { padding:8px }
        .demo-run nav svg { width:14px;color:var(--green) }
        .demo-run button[aria-pressed=true] { background:var(--fill);border-color:var(--orange);color:var(--orange) }
        .demo-run article { padding:14px 0 18px;min-height:126px }
        .demo-run article strong { color:var(--orange) }
        .demo-run p { margin-top:5px;line-height:1.55 }
        .demo-run iframe { width:100%;aspect-ratio:16/9;border:0;background:#05162b;border-radius:6px }
        .demo-run a { display:inline-flex;gap:6px;align-items:center;margin-top:12px;text-decoration:underline;text-underline-offset:3px;font-size:12px }
        @media(max-width:585px){ .demo-run nav { grid-template-columns:repeat(3,1fr) } }
      `}</style>
    </dialog>
  );
}

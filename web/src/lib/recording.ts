import { contentPrefix, connect, makeAgent, type Factory } from "./factory";

export const recording = contentPrefix + "to-record";
export const footage = contentPrefix + "footage";

// A manually entered brief can render entirely from generated scenes.
// Linear handoffs carry a clip label and must never silently lose their media.
export function textOnlyBrief(labels: Record<string, string>, text: string) {
  return !labels["factory.clip"] && !labels.source && !!text.trim();
}

// A fallback render is a result, never input footage on a retry.
export function isRenderReply(entry: {
  text: string;
  attachments: { name: string }[];
}) {
  return (
    /^(Video rendered\. Delivery failed|Rendered with )/.test(entry.text) &&
    entry.attachments.some((file) => file.name === "factory-cut.mp4")
  );
}

export function needsClip(state: string, source?: string) {
  // Manually posted tasks have no Linear handoff label. They may still be
  // queued, or the worker may already have failed looking for the clip.
  return (
    (source === undefined && (state === "ready" || state === "failed")) ||
    (state === "blocked" && (source === "missing" || source === "drive")) ||
    (state === "failed" && (source === "drive" || source === "linear"))
  );
}

// Upgrade the original script → edit wire in saved drawings as well as the template.
// Leave custom queues and disconnected editors alone.
export function recordingStep(f: Factory): Factory {
  if (
    !["content", "editing"].includes(f.id) ||
    f.edges.some((e) => ["edge-recorder", "edge-footage"].includes(e.id)) ||
    f.nodes.some(
      (n) =>
        ["to-record", "recorder", "footage"].includes(n.id) ||
        (n.type === "channel" && [recording, footage].includes(n.path)),
    )
  )
    return f;
  const scripts = f.nodes.find(
    (n) =>
      n.id === "scripts" &&
      n.type === "channel" &&
      n.path === contentPrefix + "scripts",
  );
  const input = f.edges.find(
    (e) => e.target === "edit-droid" && e.source === scripts?.id,
  );
  if (
    !scripts ||
    !input ||
    f.edges.filter((e) => e.source === scripts.id || e.target === scripts.id)
      .length !== 2 ||
    !f.edges.some((e) => e.source === "script-droid" && e.target === scripts.id)
  )
    return f;
  const { x, y } = scripts;
  const nodes = f.nodes.map((n) => {
    if (n === scripts) return { ...n, id: "to-record", path: recording };
    if (n.id === "edit-droid" || n.id === "videos")
      return { ...n, x: n.x + 268 };
    return n;
  });
  nodes.splice(f.nodes.indexOf(scripts) + 1, 0, {
    type: "channel",
    id: "footage",
    path: footage,
    x: x + 268,
    y,
  });
  nodes.splice(
    nodes.findIndex((n) => n.id === "edit-droid"),
    0,
    {
      ...makeAgent("recorder", "Agustin", "person", x + 134, y - 230),
      initials: "AS",
      note: "Record the clip and mark the Linear issue Done.",
    },
  );
  const edges = f.edges.map((e) => ({
    ...e,
    source: e === input ? "footage" : e.source,
    target: e.target === scripts.id ? "to-record" : e.target,
  }));
  const next = connect(
    { ...f, nodes, edges },
    "to-record",
    "recorder",
    "edge-recorder",
  );
  return connect(next, "recorder", "footage", "edge-footage");
}

export const recordingInstructions =
  "Attach the video directly to this issue, then mark it Done.";

export function recordingText(idea: string, script: string) {
  const title = idea
    .split("\n")[0]
    .replace(/^#+\s*/, "")
    .trim()
    .slice(0, 240);
  const evidence = idea
    .split("\n")
    .filter((line) => /^(- [ZM]-\d+ ·|\*\*Snapshot\*\*)/.test(line));
  const sources = evidence.length ? evidence.join("\n") : idea;
  const intro = "Record: " + title + "\n\n" + recordingInstructions + "\n\n";
  const body = script.replace(/^# Script · [^\n]+\n+/, "").trim();
  const refs = "\n\n## Sources\n" + sources.slice(0, 3000);
  return intro + body.slice(0, 9900 - intro.length - refs.length) + refs;
}

// Board can deliver the issue label before the sync receipt provides a URL.
export function recordingLink(labels: Record<string, string> = {}) {
  const url = labels["linear.url"];
  if (url?.startsWith("https://linear.app/")) return url;
  if (/^ZEL-[1-9]\d*$/.test(labels.issue ?? ""))
    return "https://linear.app/zelto-ai/issue/" + labels.issue;
}

// An editor rerun can arrive after the original recording request was posted.
// Only accept scripts submitted through the owning app, never mirrored comments.
export function revisedScript(
  replies: readonly {
    text: string;
    deleted?: boolean;
    by: { actor: string; principal: string };
  }[],
  owner: string,
  clipUrl?: string,
) {
  for (const r of [...replies].reverse()) {
    if (r.deleted || r.by.actor !== owner || r.by.principal !== owner) continue;
    const title = /^## ([^\n]+) · Revised recording brief\r?\n/.exec(
      r.text,
    )?.[1];
    const start = r.text.indexOf("\n## Script\n");
    if (!title || start < 0) continue;
    return ["# Script · " + title, clipUrl, r.text.slice(start).trim()]
      .filter(Boolean)
      .join("\n\n")
      .slice(0, 9990);
  }
}

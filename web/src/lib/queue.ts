import { recording } from "./recording";
import { elapsed, taskTitle, type Queue, type Task } from "./live";

export function holder(actor: string) {
  return actor.split(/[+:/]/).at(-1) || actor;
}

// Preserve the source titles for tooltips and the full thread. Only strip words
// shared by the visible rows. Identical snapshots need a run identifier too.
function rowTitles(rows: Task[]) {
  const titles = rows.map(taskTitle);
  if (rows.length < 2) return titles;
  const words = titles.map((title) => title.trim().split(/\s+/));
  let start = 0;
  while (
    words.every(
      (w) =>
        w.length > start + 1 &&
        w[start].toLowerCase() === words[0][start].toLowerCase(),
    )
  )
    start++;
  const identical = titles.every((t) => t === titles[0]);
  return titles.map((title, i) => {
    const short = identical
      ? title.replace(/^.+?\s+·\s+/, "")
      : words[i]
          .slice(start)
          .join(" ")
          .replace(/^[·:–—-]\s+/, "");
    if (titles.indexOf(title) === titles.lastIndexOf(title)) return short;
    const stamp = "#" + (rows.length - i);
    return stamp + " · " + short;
  });
}

export function queueFace(q: Queue) {
  const { active, counts, completed, waitingForYou, now } = q;
  const quiet = active.length === 0;
  const record = active.some((t) => t.path === recording);
  const readyReviews = active.filter((t) => t.readyReview).length;
  const metrics = [
    { state: "approval", label: "waiting for you", count: waitingForYou },
    {
      state: record ? "approval" : "ready",
      label: record ? "waiting for you" : "ready",
      count: (counts.ready ?? 0) - readyReviews,
    },
    { state: "claimed", label: "claimed", count: counts.claimed },
    {
      state: "blocked",
      label: "blocked",
      count: (counts.blocked ?? 0) - (waitingForYou - readyReviews),
    },
    { state: "waiting", label: "waiting on tasks", count: counts.waiting },
    {
      state: "ping",
      label: counts.ping === 1 ? "message" : "messages",
      count: counts.ping,
    },
  ].filter((metric) => metric.count > 0);
  const limit = quiet || counts.failed ? 2 : 3;
  const shown = (quiet ? completed : active).slice(0, limit);
  const titles = rowTitles(shown);
  const rows = shown.map((task, i) => {
    const time = task.state === "completed" ? task.completedAt : task.createdAt;
    const fact =
      task.state === "claimed" && task.actor
        ? holder(task.actor)
        : time
          ? elapsed(now - Date.parse(time))
          : undefined;
    return { task, label: titles[i], fact };
  });
  return {
    quiet,
    metrics,
    rows,
    more: quiet ? 0 : active.length - shown.length,
  };
}

export function isApproval(t: Task) {
  return (
    !!t.readyReview || (t.state === "blocked" && t.kind === "awaiting_approval")
  );
}

// Prefer decisions we can make here, then decisions linked to another editor.

export function reviewOrder(tasks: Task[], selected?: string) {
  const rank = (t: Task) =>
    t.id === selected
      ? 0
      : !isApproval(t)
        ? 4
        : !t.managedBy || t.readyReview
          ? 1
          : t.ownerUrl
            ? 2
            : 3;
  return [...tasks].sort((a, b) => rank(a) - rank(b));
}

export function reviewLink(t: Task) {
  if (!t.managedBy || !t.ownerUrl || !isApproval(t)) return;
  const url = new URL(t.ownerUrl);
  url.searchParams.set("review", t.id);
  return url.href;
}

import { useEffect, useState } from "react";
import type { Factory } from "./factory";
import { blank, type Task, type Snapshot } from "./live";
import { matchesLabels } from "./review";

type GuestTask = Task & { comments: string[] };
type Change = {
  action: string;
  id: string;
  path: string;
  text?: string;
  factory: string;
};
type GuestSnapshot = Snapshot & { changeGuestTask: (change: Change) => void };

export function guestActions(snapshot: Snapshot) {
  return (snapshot as Partial<GuestSnapshot>).changeGuestTask;
}

export function guestComments(t: Task) {
  return (t as Partial<GuestTask>).comments;
}

// Use the current drawing even if the task predates a change to the wiring.
// Copies of a channel across factories share one queue within this tab.
function reviewRoute(factories: Factory[], path: string, preferred: string) {
  const ordered = [...factories].sort(
    (a, b) => Number(b.id === preferred) - Number(a.id === preferred),
  );
  for (const f of ordered) {
    const person = f.nodes.find(
      (n) =>
        n.type === "agent" &&
        n.kind === "person" &&
        f.edges.some(
          (e) =>
            e.target === n.id &&
            e.kind === "watches" &&
            matchesLabels(e.filter, {}) &&
            f.nodes.some(
              (c) =>
                c.id === e.source && c.type === "channel" && c.path === path,
            ),
        ),
    );
    if (person?.type !== "agent") continue;
    const outputs = f.nodes.flatMap((n) =>
      n.type === "channel" &&
      f.edges.some((e) => e.source === person.id && e.target === n.id)
        ? [n.path]
        : [],
    );
    return { name: person.name, outputs: [...new Set(outputs)] };
  }
}

export function changeTasks(
  tasks: GuestTask[],
  factories: Factory[],
  change: Change,
): GuestTask[] {
  const { action, id, path, factory } = change;
  const text = change.text?.trim();
  if (["create", "reply", "cancel"].includes(action) && !text)
    throw Error("Enter a message first.");
  const now = new Date().toISOString();
  function create(
    id: string,
    path: string,
    text: string,
    source?: string,
  ): GuestTask {
    const route = reviewRoute(factories, path, factory);
    return {
      id,
      path,
      text,
      author: "You",
      createdAt: now,
      comments: [],
      state: route ? "blocked" : "ready",
      ...(route && { kind: "awaiting_approval", assignee: route.name }),
      ...(source && { needs: [source] }),
    };
  }
  if (action === "create" && text) {
    if (tasks.some((t) => t.id === id)) return tasks;
    return [...tasks, create(id, path, text)];
  }
  const task = tasks.find((t) => t.id === id && t.path === path);
  if (!task) throw Error("Task no longer exists in this tab.");
  const replace = (patch: Partial<GuestTask>) =>
    tasks.map((t) => (t === task ? { ...t, ...patch } : t));
  if (action === "reply" && text)
    return replace({
      comments: [...task.comments, text],
      replies: task.comments.length + 1,
    });
  if (!["blocked", "ready"].includes(task.state))
    throw Error("Task already closed.");
  if (action === "cancel")
    return replace({ state: "canceled", kind: undefined, result: text });
  if (action !== "approve") throw Error("This action requires a cloud worker.");
  const route = reviewRoute(factories, path, factory);
  if (!route?.outputs.length)
    throw Error("Connect the reviewer to an output channel first.");
  const next = replace({
    state: "completed",
    kind: undefined,
    completedAt: now,
    result: "Approved → " + route.outputs.join(", "),
  });
  return [
    ...next,
    ...route.outputs.map((destination) =>
      create(crypto.randomUUID(), destination, task.text, id),
    ),
  ];
}

const key = "factory-floor.guest.tasks.v1";
export function useGuestTasks(
  enabled: boolean,
  factories: Factory[],
): Snapshot {
  const [tasks, update] = useState<GuestTask[]>(() => {
    if (!enabled || typeof window === "undefined") return [];
    try {
      return JSON.parse(sessionStorage.getItem(key) ?? "[]") as GuestTask[];
    } catch {
      return [];
    }
  });
  const [now, tick] = useState(() => Date.now());
  useEffect(() => {
    if (!enabled) return;
    const timer = setInterval(() => tick(Date.now()), 30000);
    return () => clearInterval(timer);
  }, [enabled]);
  if (!enabled) return blank;
  const snapshot: GuestSnapshot = {
    ...blank,
    now,
    tasks,
    changeGuestTask(change) {
      const next = changeTasks(tasks, factories, change);
      try {
        sessionStorage.setItem(key, JSON.stringify(next));
      } catch {
        throw Error(
          "Cannot save the queue in this tab. Check browser storage.",
        );
      }
      update(next);
      tick(Date.now());
    },
  };
  return snapshot;
}

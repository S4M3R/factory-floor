import { useEffect, useRef, useState } from "react";
import type { Factory } from "./factory";
import { blank, type Task, type Snapshot } from "./live";
import { showcaseTasks } from "./showcase";
import {
  guestVideoId,
  playable,
  registerGuestVideo,
  releaseGuestVideo,
} from "./video";
import { matchesLabels } from "./review";

type GuestTask = Task & { comments: string[] };
type Change = {
  action: string;
  id: string;
  path: string;
  text?: string;
  factory: string;
};
type GuestSnapshot = Snapshot & {
  changeGuestTask: (change: Change) => void;
  appendVideo: (task: GuestTask) => void;
};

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

// Replay projects are versioned with the deployment. Keep the visitor's replies
// and edits on reload, but never use cached asset references or duplicate a run.
export function mergeGuestTasks(
  saved: GuestTask[],
  published: Task[],
): GuestTask[] {
  const tasks = new Map(saved.map((task) => [task.id, task]));
  const merged = new Map(
    [...tasks].filter(
      ([id, task]) =>
        !id.startsWith("showcase-") &&
        (!task.video ||
          (guestVideoId(id) && task.video.id === id && playable(task.video))),
    ),
  );
  for (const task of published) {
    const previous = tasks.get(task.id);
    const comments = previous?.comments ?? [];
    merged.set(task.id, { ...task, comments, replies: comments.length });
  }
  return [...merged.values()];
}

// IndexedDB holds the raw media, indexed by the random keys stored in this
// tab's sessionStorage. Only retrieve files referenced by the current queue.
async function videoStore(
  id: string,
  value?: Blob | null,
): Promise<Blob | undefined> {
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open("factory-floor-guest", 1);
    request.onupgradeneeded = () => request.result.createObjectStore("videos");
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  try {
    return await new Promise<Blob | undefined>((resolve, reject) => {
      const tx = db.transaction(
        "videos",
        value === undefined ? "readonly" : "readwrite",
      );
      const store = tx.objectStore("videos");
      const request =
        value === undefined
          ? store.get(id)
          : value === null
            ? store.delete(id)
            : store.put(value, id);
      tx.oncomplete = () =>
        resolve(request.result instanceof Blob ? request.result : undefined);
      tx.onabort = () => reject(tx.error ?? Error("Video storage failed."));
    });
  } finally {
    db.close();
  }
}

export async function saveGuestVideo(
  snapshot: Snapshot,
  video: Blob,
  text: string,
  path: string,
  needs?: string[],
): Promise<void> {
  const append = (snapshot as Partial<GuestSnapshot>).appendVideo;
  if (!append) throw Error("Open a visitor workspace to save this video.");
  const id = "guest-video-" + crypto.randomUUID();
  const type = video.type.toLowerCase().split(";")[0].trim();
  const ext =
    type === "video/webm" ? "webm" : type === "video/quicktime" ? "mov" : "mp4";
  const file = { id, name: "factory-cut." + ext, type };
  if (!video.size || !playable(file))
    throw Error("The recording must be a nonempty MP4, WebM or MOV file.");
  if (!path.trim()) throw Error("Choose an output channel.");
  await videoStore(id, video);
  try {
    registerGuestVideo(id, video);
    append({
      id,
      path,
      text: text.trim() || "Finished video",
      video: file,
      author: "You",
      state: "ready",
      createdAt: new Date().toISOString(),
      comments: [],
      needs,
    });
  } catch (error) {
    releaseGuestVideo(id);
    await videoStore(id, null).catch(() => {});
    throw error;
  }
}

const key = "factory-floor.guest.tasks.v1";
export function useGuestTasks(
  enabled: boolean,
  factories: Factory[],
): Snapshot {
  const [tasks, update] = useState<GuestTask[]>(() => {
    if (!enabled || typeof window === "undefined") return [];
    try {
      return mergeGuestTasks(
        JSON.parse(sessionStorage.getItem(key) ?? "[]"),
        showcaseTasks,
      );
    } catch {
      return mergeGuestTasks([], showcaseTasks);
    }
  });
  const current = useRef(tasks);
  const active = useRef(false);
  const [now, tick] = useState(() => Date.now());
  useEffect(() => {
    if (!enabled) return;
    active.current = true;
    let stopped = false;
    for (const task of current.current) {
      if (!task.video || !guestVideoId(task.id)) continue;
      void videoStore(task.id)
        .then((blob) => {
          if (stopped) return;
          if (!blob) throw Error("Recording unavailable");
          registerGuestVideo(task.id, blob);
          update([...current.current]);
        })
        .catch(() => {
          if (stopped) return;
          current.current = current.current.map((t) =>
            t.id === task.id
              ? { ...t, result: "Video unavailable in browser storage." }
              : t,
          );
          update(current.current);
        });
    }
    const timer = setInterval(() => tick(Date.now()), 30000);
    return () => {
      stopped = true;
      active.current = false;
      clearInterval(timer);
      for (const task of current.current)
        if (guestVideoId(task.id)) releaseGuestVideo(task.id);
    };
  }, [enabled]);
  if (!enabled) return blank;
  function save(next: GuestTask[]) {
    if (!active.current) throw Error("This workspace is no longer open.");
    try {
      sessionStorage.setItem(key, JSON.stringify(next));
    } catch {
      throw Error("Cannot save the queue in this tab. Check browser storage.");
    }
    current.current = next;
    update(next);
    tick(Date.now());
  }
  const snapshot: GuestSnapshot = {
    ...blank,
    now,
    tasks,
    changeGuestTask(change) {
      save(changeTasks(current.current, factories, change));
    },
    appendVideo(task) {
      save([...current.current, task]);
    },
  };
  return snapshot;
}

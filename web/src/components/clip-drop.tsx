import { useRef, useState } from "react";
import type { Task } from "@/lib/live";
import { footage, needsClip } from "@/lib/recording";

async function uploadClip(task: string, file: File) {
  if (
    !file.type.startsWith("video/") ||
    !file.size ||
    file.size > 100 * 1024 * 1024
  )
    throw Error("Choose a video up to 100 MB.");
  const post = async (upload: unknown) => {
    const res = await fetch("/api/footage", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ task, upload }),
    });
    if (res.status === 409)
      throw Error("Task changed. Check its status and attachments.");
    if (!res.ok)
      throw Error("Board upload unavailable. Retry the clip upload.");
    return res.json();
  };
  const sha256 = btoa(
    String.fromCharCode(
      ...new Uint8Array(
        await crypto.subtle.digest("SHA-256", await file.arrayBuffer()),
      ),
    ),
  );
  const ticket = await post({
    name: file.name,
    type: file.type,
    size: file.size,
    sha256,
  });
  const put = await fetch(ticket.url, {
    method: "PUT",
    headers: ticket.headers,
    body: file,
  });
  if (!put.ok) throw Error("Clip upload failed.");
  await post(ticket.id);
}

export function ClipDrop({ tasks }: { tasks: Task[] }) {
  const waiting = tasks.filter(
    (t) =>
      t.path === footage &&
      !t.managedBy &&
      needsClip(t.state, t.labels?.["factory.clip"]),
  );
  if (!waiting.length) return null;
  if (waiting.length > 1)
    return <small>Open footage to choose a recording.</small>;
  return <ClipUpload key={waiting[0].id} task={waiting[0].id} />;
}

function ClipUpload({ task }: { task: string }) {
  const picker = useRef<HTMLInputElement>(null);
  const [state, setState] = useState<"idle" | "uploading" | "attached">("idle");
  const [error, setError] = useState("");
  async function attach(file?: File) {
    if (!file || state !== "idle") return;
    setState("uploading");
    setError("");
    try {
      await uploadClip(task, file);
      setState("attached");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Upload failed.");
      setState("idle");
    }
  }
  return (
    <div
      className="clip-drop nodrag nopan"
      role="status"
      onClick={(e) => e.stopPropagation()}
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes("Files")) e.preventDefault();
      }}
      onDrop={(e) => {
        if (!e.dataTransfer.files.length) return;
        e.preventDefault();
        e.stopPropagation();
        void attach(e.dataTransfer.files[0]);
      }}
    >
      {state === "idle" ? (
        <>
          <input
            hidden
            type="file"
            ref={picker}
            accept="video/*"
            onChange={(e) => {
              void attach(e.target.files?.[0]);
              e.target.value = "";
            }}
          />
          <button type="button" onClick={() => picker.current?.click()}>
            Choose video
          </button>{" "}
          or drop here · up to 100 MB
          {error && <div role="alert">{error}</div>}
        </>
      ) : state === "uploading" ? (
        "Uploading…"
      ) : (
        "Recording attached"
      )}
    </div>
  );
}

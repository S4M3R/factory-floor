import { useState, useEffect } from "react";
import { blank, type Snapshot } from "@/lib/live";
import type { Factory } from "@/lib/factory";

// Keep the stream above the keyed editor so taking a door never clears the
// queue. Each factory still gets presence from its own worker channel.
export function useBoard(list: Factory[], active: string) {
  const params = new URLSearchParams({ id: active });
  const paths = new Set(
    list.flatMap((f) =>
      f.nodes.flatMap((n) => (n.type === "channel" ? [n.path] : [])),
    ),
  );
  for (const path of paths) params.append("path", path);
  const stream = list.length ? params.toString() : "";
  const [snapshot, show] = useState<Snapshot>(blank);
  const [signal, status] = useState("Connecting");
  useEffect(() => {
    if (!stream) return;
    const events = new EventSource("/api/live?" + stream);
    events.onmessage = (e) => {
      const data = JSON.parse(e.data);
      if (data.error) {
        status("Unavailable");
        return;
      }
      status(data.retrying ? "Reconnecting" : "Live");
      // Retain verified sightings across the live stream’s periodic reconnects.
      show((previous) => {
        const posts = { ...previous.posts };
        for (const [handle, at] of Object.entries<number>(data.posts ?? {}))
          if (!Object.hasOwn(posts, handle) || at > posts[handle])
            posts[handle] = at;
        return { ...data, posts };
      });
    };
    events.onerror = () => status("Reconnecting");
    return () => events.close();
  }, [stream]);
  return { snapshot, signal };
}

import type { BoardEventView, MessageView } from "@vercel/board";
import type { Snapshot } from "./live";

// Keep qualified handles distinct. A short profile also accepts its owner's handle.
export function remember(
  data: Snapshot,
  handle: string | undefined,
  time: string,
) {
  if (!handle) return;
  const at = Date.parse(time);
  const posts = (data.posts ??= {});
  for (const key of new Set([
    handle.toLowerCase(),
    handle.toLowerCase().replace(/^[^/]+\//, ""),
  ])) {
    if (!Object.hasOwn(posts, key) || posts[key] < at) posts[key] = at;
  }
}
// Hosted actors use principal+profile, local Board uses board:client:profile.
// A person's unqualified handle must never connect an agent with the same name.
function isProfile(actor: string) {
  return actor.includes("+") || actor.startsWith("board:client:");
}
export function seenPost(data: Snapshot, m: MessageView) {
  if (!m.deleted && (m.by.profile || isProfile(m.by.actor)))
    remember(data, m.author?.handle ?? m.by.profile ?? undefined, m.createdAt);
}
export function seenEvent(data: Snapshot, event: BoardEventView) {
  if (event.type === "actor.seen") {
    if (!isProfile(event.payload.actor) && event.payload.kind !== "profile")
      return false;
    remember(data, event.payload.handle, event.createdAt);
  } else if (event.type === "task.claimed" || event.type === "message.posted") {
    const by = event.payload.by;
    if (!by.profile && !isProfile(by.actor)) return false;
    remember(
      data,
      event.actor?.handle ?? by.profile ?? undefined,
      event.createdAt,
    );
  } else return false;
  return true;
}

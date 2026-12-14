export type VideoFile = { id: string; name: string; type?: string };

export function playable(file: VideoFile) {
  return ["video/mp4", "video/webm", "video/quicktime"].includes(
    file.type?.toLowerCase().split(";")[0].trim() ?? "",
  );
}

// A visitor recording is local to this document. Never trust a URL from a
// serialized task, or pass a local file handle to the private thread API.
const localVideos = new Map<string, string>();
export function guestVideoId(id: string) {
  return /^guest-video-[a-f0-9-]{36}$/.test(id);
}
export function releaseGuestVideo(id: string) {
  const previous = localVideos.get(id);
  if (previous) URL.revokeObjectURL(previous);
  localVideos.delete(id);
}
export function registerGuestVideo(id: string, blob: Blob) {
  if (
    !guestVideoId(id) ||
    !blob.size ||
    !playable({ id, name: "", type: blob.type })
  )
    throw Error("Invalid visitor video.");
  const url = URL.createObjectURL(blob);
  releaseGuestVideo(id);
  localVideos.set(id, url);
}

export function showcaseUrl(root: string, file: string) {
  if (root === file && guestVideoId(file)) return localVideos.get(file);
  if (root === file && /^showcase-[a-f0-9-]{36}$/.test(file)) {
    return "/showcase/" + file + ".mp4";
  }
}
export function attachmentUrl(root: string, file: string) {
  const publicUrl = showcaseUrl(root, file);
  if (publicUrl) return publicUrl;
  if (guestVideoId(root) || guestVideoId(file)) return "";
  return "/api/thread?" + new URLSearchParams({ id: root, file });
}

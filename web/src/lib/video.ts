export type VideoFile = { id: string; name: string; type?: string };

export function playable(file: VideoFile) {
  return ["video/mp4", "video/webm", "video/quicktime"].includes(
    file.type?.toLowerCase().split(";")[0].trim() ?? "",
  );
}

export function attachmentUrl(root: string, file: string) {
  return "/api/thread?" + new URLSearchParams({ id: root, file });
}

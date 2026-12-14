import { offline, team } from "@/lib/board";
import { enabled } from "@/lib/linear";

// The editor's local Board must never be served as a public API.
export function POST(request: Request) {
  if (offline || !enabled) return new Response(null, { status: 404 });
  return team.fetch(request);
}

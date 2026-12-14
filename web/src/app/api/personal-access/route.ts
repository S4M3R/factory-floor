import { z } from "zod";
import {
  canStore,
  checkAccess,
  issueAccess,
  revokeAccess,
} from "@/lib/webhook-store";

const request = z.object({
  factory: z.string().regex(/^[a-z0-9][a-z0-9_-]{0,47}$/),
  agent: z.string().regex(/^[a-zA-Z0-9_-]{1,80}$/),
  action: z.enum(["status", "issue", "revoke"]),
});
export async function POST(req: Request) {
  if (!req.headers.get("content-type")?.startsWith("application/json"))
    return new Response(null, { status: 415 });
  const result = request.safeParse(await req.json().catch(() => null));
  if (!result.success) return new Response(null, { status: 400 });
  if (!canStore)
    return Response.json(
      {
        error:
          "Remote MCP not connected. Private Redis storage is missing. Use CLI + Board skill or connect Redis.",
      },
      { status: 503 },
    );
  const { factory, agent, action } = result.data;
  const id = factory + ":" + agent;
  try {
    if (action === "issue")
      return Response.json(
        { key: await issueAccess(id), configured: true },
        { headers: { "Cache-Control": "no-store" } },
      );
    if (action === "revoke") await revokeAccess(id);
    return Response.json({ configured: await checkAccess(id) });
  } catch {
    return Response.json(
      { error: "Private storage unavailable." },
      { status: 503 },
    );
  }
}

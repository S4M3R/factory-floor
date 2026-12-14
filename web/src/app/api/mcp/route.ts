import { discover } from "@/lib/mcp";
import { z } from "zod";
import { toolUrl } from "@/lib/factory";
export async function POST(req: Request) {
  const spec = z
    .object({
      name: z.string(),
      url: toolUrl,
      auth: z
        .string()
        .regex(/^env:MCP_[A-Z0-9_]+$/)
        .optional(),
    })
    .safeParse(await req.json().catch(() => null));
  if (!spec.success) return new Response(null, { status: 400 });
  return Response.json(await discover(spec.data));
}

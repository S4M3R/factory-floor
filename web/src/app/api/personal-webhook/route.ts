import { z } from "zod";
import { team } from "@/lib/board";
import { canStore, getHook, putHook, deleteHook } from "@/lib/webhook-store";
import { destination, deliver } from "@/lib/webhook";
import { channelPath } from "@/lib/factory";

const schema = z.object({
  factory: z.string().regex(/^[a-z0-9][a-z0-9_-]{0,47}$/),
  agent: z.string().regex(/^[a-zA-Z0-9_-]{1,80}$/),
  action: z.enum(["status", "save", "test", "delete"]),
  url: z.string().trim().max(4096).optional(),
  key: z
    .string()
    .trim()
    .max(2048)
    .regex(/^[!-~]*$/)
    .default(""),
  channel: channelPath.optional(),
});
const failure = (error: string, status = 400) =>
  Response.json({ error }, { status });
export async function POST(req: Request) {
  if (!req.headers.get("content-type")?.startsWith("application/json"))
    return failure("Expected JSON", 415);
  const result = schema.safeParse(await req.json().catch(() => null));
  if (!result.success) return failure("Check webhook details.");
  const { action, factory, agent, url, key, channel } = result.data;
  const id = factory + ":" + agent;
  if (!canStore)
    return failure(
      "Wake-up webhook not connected. Private Redis storage is missing.",
      503,
    );
  try {
    if (action === "save") {
      if (!url || !(await destination(url).catch(() => undefined)))
        return failure("Enter a public HTTPS webhook URL.");
      const { cursor } = await team.poll({ channel: "factory/", last: 1 });
      await putHook(id, { url, key, cursor, version: crypto.randomUUID() });
      return Response.json({ configured: true });
    }
    if (action === "delete") {
      await deleteHook(id);
      return Response.json({ configured: false });
    }
    const hook = await getHook(id);
    if (action === "test") {
      if (!hook || !channel?.startsWith("factory/"))
        return failure("Save a webhook and choose a channel first.");
      try {
        await deliver(hook, {
          id: "test",
          channel,
          title: "Factory Floor webhook test",
        });
      } catch {
        return failure("Test failed. Check the endpoint and key.", 502);
      }
    }
    return Response.json({ configured: !!hook });
  } catch {
    return failure("Webhook storage or Board unavailable.", 503);
  }
}

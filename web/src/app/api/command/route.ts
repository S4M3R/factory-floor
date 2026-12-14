import { generateText, Output, NoObjectGeneratedError } from "ai";
import { gateway } from "@ai-sdk/gateway";
import { openai } from "@ai-sdk/openai";
import { z } from "zod";
import { simpleCommand } from "@/lib/command";
import { factorySchema } from "@/lib/factory";
import {
  context,
  instructions,
  plan,
  scheduleCommand,
  watchPlan,
} from "@/lib/voice/changes";

export async function POST(req: Request) {
  if (!req.headers.get("content-type")?.startsWith("application/json"))
    return new Response(null, { status: 415 });
  const body = z
    .object({
      command: z.string().trim().min(1).max(800),
      factory: factorySchema,
      references: z.string().max(32000),
      image: z
        .string()
        .max(2000000)
        .regex(/^data:image\/png;base64,[a-zA-Z0-9+/=]+$/)
        .optional(),
    })
    .safeParse(await req.json().catch(() => null));
  if (!body.success)
    return Response.json(
      { error: "Invalid command or drawing." },
      { status: 400 },
    );
  const { command, factory, references, image } = body.data;
  let refs: unknown;
  try {
    refs = JSON.parse(references);
  } catch {
    return Response.json(
      { error: "Invalid command references." },
      { status: 400 },
    );
  }
  const selection = z
    .object({
      selected: z.string().nullish(),
      pin: z.object({ nodeId: z.string().nullish() }).nullish(),
      timezone: z.string().max(100).optional(),
    })
    .safeParse(refs);
  if (!image && selection.success) {
    const { pin, selected, timezone } = selection.data;
    const daily = scheduleCommand(
      factory,
      command,
      (pin ? pin.nodeId : selected) ?? undefined,
      timezone,
    );
    if (daily) return Response.json({ plan: daily, source: "Local rule" });
  }
  const direct = !!process.env.OPENAI_API_KEY;
  const configured =
    direct ||
    process.env.AI_GATEWAY_API_KEY ||
    process.env.VERCEL_OIDC_TOKEN ||
    process.env.VERCEL;
  if (configured) {
    try {
      const { output } = await generateText({
        model: direct
          ? openai("gpt-5.4-mini")
          : gateway(process.env.FACTORY_MODEL || "openai/gpt-5.4-mini"),
        system: instructions,
        messages: [
          {
            role: "user",
            content: [
              {
                type: "text",
                text: JSON.stringify({
                  factory: context(factory, !!image),
                  references: refs,
                  command,
                }),
              },
              ...(image ? [{ type: "image" as const, image }] : []),
            ],
          },
        ],
        output: Output.object({ schema: plan }),
        ...(image && direct
          ? { providerOptions: { openai: { reasoningEffort: "low" } } }
          : {}),
        maxRetries: 1,
        abortSignal: AbortSignal.timeout(30000),
      });
      return Response.json({
        plan: output,
        source: direct ? "OpenAI" : "AI Gateway",
      });
    } catch (error) {
      if (NoObjectGeneratedError.isInstance(error)) {
        return Response.json({
          plan: { changes: [], reply: "Which item should I change, and how?" },
        });
      }
    }
  }
  const paths = factory.nodes
    .filter((n) => n.type === "channel")
    .map((n) => n.path);
  const local =
    !configured &&
    !image &&
    /^(?:add|create|make)\b.*\bwatch(?:es|ing)?\b/i.test(command) &&
    simpleCommand(command, paths);
  if (local)
    return Response.json({
      plan: watchPlan(factory, local),
      source: "Local rule",
    });
  return Response.json(
    {
      error: configured
        ? "Model unavailable. Check access and billing, then retry."
        : "Set OPENAI_API_KEY or AI_GATEWAY_API_KEY to enable AI commands.",
    },
    { status: 503 },
  );
}

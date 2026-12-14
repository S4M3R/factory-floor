import { z } from "zod";
import { instructions, plan } from "@/lib/voice/changes";

export async function POST(req: Request) {
  if (
    req.headers.get("content-type") !== "application/json" ||
    req.headers.get("sec-fetch-site") === "cross-site"
  )
    return new Response(null, { status: 403 });
  const key = process.env.OPENAI_API_KEY;
  if (!key)
    return Response.json(
      {
        error:
          "Voice needs OPENAI_API_KEY on the server. You can type instead.",
      },
      { status: 503 },
    );
  try {
    const res = await fetch(
      "https://api.openai.com/v1/realtime/client_secrets",
      {
        method: "POST",
        headers: {
          Authorization: "Bearer " + key,
          "Content-Type": "application/json",
        },
        signal: AbortSignal.timeout(12000),
        body: JSON.stringify({
          expires_after: { anchor: "created_at", seconds: 60 },
          session: {
            type: "realtime",
            model: "gpt-realtime-2.1",
            audio: {
              input: {
                transcription: { model: "gpt-transcribe" },
                turn_detection: {
                  type: "server_vad",
                  silence_duration_ms: 850,
                  create_response: false,
                  interrupt_response: false,
                },
              },
              output: { voice: "marin" },
            },
            instructions:
              instructions +
              " Call edit_factory once before speaking. For questions or ambiguous requests use empty changes and a clarifying reply. Do not narrate your next step. You may first call inspect_node with an existing ID to point at a node. After edit_factory, speak the tool result exactly. Never ask permission unless the tool explicitly asks a deletion question. The user's audio is the request. The last text item provides canvas context only.",
            tools: [
              {
                type: "function",
                name: "edit_factory",
                description:
                  "Apply one atomic edit. The editor handles undo and any required deletion confirmation.",
                parameters: z.toJSONSchema(plan, { target: "draft-7" }),
              },
              {
                type: "function",
                name: "inspect_node",
                description: "Point at a relevant node on the drawing.",
                parameters: {
                  type: "object",
                  properties: { id: { type: "string" } },
                  required: ["id"],
                },
              },
            ],
          },
        }),
      },
    );
    const data = await res.json();
    if (!res.ok || typeof data.value !== "string") throw Error();
    return Response.json(
      { token: data.value },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch {
    return Response.json(
      {
        error:
          "Voice unavailable. Check OpenAI Realtime access. You can type instead.",
      },
      { status: 502 },
    );
  }
}

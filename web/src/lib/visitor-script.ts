import type { Board } from "@vercel/board";
import { z } from "zod";

export const visitorInput = z.strictObject({
  brief: z.string().max(700).trim().min(1),
  instructions: z.string().max(500).optional(),
  stage: z.enum(["idea", "script"]).default("script"),
});
export const visitorOutput = z.object({
  lines: z.array(z.string().trim().min(1).max(90)).min(4).max(6),
});

const channel = "factory/showcase/usage";
const dailyLimit = 20;

export async function reserveVisitorCall(b: Board, now = new Date()) {
  const date = now.toISOString().slice(0, 10);
  // Reading only skips occupied slots. Board's atomic post by ID decides
  // races, including when another instance read the same stale page.
  const { messages } = await b.channel(channel).messages({ limit: dailyLimit });
  const taken = new Set(messages.map((m) => m.text.split(" ", 1)[0]));
  const nonce = crypto.randomUUID();
  for (let slot = 0; slot < dailyLimit; slot++) {
    const id = `visitor-${date}-${slot}`;
    if (taken.has(id)) continue;
    const text = id + " " + nonce;
    const landed = await b.post(channel, { id, text, noSync: true });
    if (landed.text === text) return date;
  }
}

export function sameSite(req: Request) {
  const site = req.headers.get("sec-fetch-site");
  return (
    (!site || site === "same-origin") &&
    req.headers.get("origin") === new URL(req.url).origin
  );
}

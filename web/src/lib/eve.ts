import type { Agent } from "./factory";

export async function askEve(
  agent: Agent,
  prompt: string,
  signal: AbortSignal,
) {
  if (!process.env.VERCEL_URL || !process.env.CRON_SECRET)
    throw Error("eve is not connected to this deployment");
  const res = await fetch(
    "https://" + process.env.VERCEL_URL + "/eve/v1/floor/work",
    {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-floor-secret": process.env.CRON_SECRET,
        "x-vercel-protection-bypass":
          process.env.VERCEL_AUTOMATION_BYPASS_SECRET ?? "",
      },
      signal,
      redirect: "error",
      body: JSON.stringify({ agent: agent.id, model: agent.model, prompt }),
    },
  );
  if (!res.headers.get("content-type")?.includes("application/json"))
    throw Error("eve endpoint not connected · HTTP " + res.status);
  const result = await res.json();
  if (!res.ok || !result.text)
    throw Error(
      "AI Gateway not connected · " +
        String(result.error ?? res.status).slice(0, 190),
    );
  return String(result.text);
}

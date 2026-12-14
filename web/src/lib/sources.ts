import { getToken } from "@vercel/connect";
import { connector, principal } from "./zernio-auth";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { mkdir, appendFile } from "node:fs/promises";
import { z } from "zod";
import { zernioURL } from "./factory";
const run = promisify(execFile);
export async function zernioToken() {
  if (process.env.VERCEL) {
    try {
      return await getToken(connector, principal);
    } catch {
      // A separately provisioned bearer is supported until the first consent.
    }
  }
  if (process.env.MCP_ZERNIO_TOKEN) return process.env.MCP_ZERNIO_TOKEN;
  if (process.platform === "darwin" && !process.env.VERCEL) {
    try {
      const { stdout } = await run(
        "/usr/bin/security",
        ["find-generic-password", "-s", "Claude Code-credentials", "-w"],
        { timeout: 4000 },
      );
      const tokens: Record<
        string,
        {
          serverName: string;
          serverUrl: string;
          accessToken: string;
          expiresAt: number;
        }
      > = JSON.parse(stdout).mcpOAuth;
      const oauth = Object.values(tokens).find(
        (t) => t.serverName === "zernio" && t.serverUrl === zernioURL,
      );
      if (oauth?.accessToken && oauth.expiresAt > Date.now())
        return oauth.accessToken;
    } catch {}
  }
  throw Error(
    "Zernio needs auth. Refresh the project MCP login or set MCP_ZERNIO_TOKEN.",
  );
}
async function monidAPI(path: string, body?: unknown) {
  const response = await fetch("https://api.monid.ai/v1/" + path, {
    method: body ? "POST" : "GET",
    headers: {
      Authorization: "Bearer " + process.env.MCP_MONID_TOKEN,
      "Content-Type": "application/json",
    },
    body: body ? JSON.stringify(body) : undefined,
    redirect: "error",
    signal: AbortSignal.timeout(15000),
  });
  if (!response.ok)
    throw Error(
      response.status === 401
        ? "monid needs auth"
        : "monid returned " + response.status,
    );
  return response.json();
}
async function monid(args: string[]) {
  if (process.env.MCP_MONID_TOKEN) {
    if (args[0] === "balance") return monidAPI("wallet/balance");
    let run = await monidAPI("run", {
      provider: "sft",
      endpoint: "/free/youtube/search",
      input: { body: JSON.parse(args[args.indexOf("-i") + 1]) },
    });
    for (
      let attempt = 0;
      attempt < 35 &&
      run.runId &&
      !["FAILED", "COMPLETED", "CANCELLED"].includes(run.status);
      attempt++
    ) {
      await new Promise((done) => setTimeout(done, 900));
      run = await monidAPI("runs/" + encodeURIComponent(run.runId));
    }
    return run;
  }
  if (process.env.VERCEL) throw Error("monid needs auth");
  try {
    const { stdout } = await run("monid", [...args, "-j"], {
      timeout: 45000,
      maxBuffer: 2 * 1024 * 1024,
    });
    return JSON.parse(stdout);
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT")
      throw Error("monid CLI not installed");
    throw Error("monid unavailable. Check CLI login and balance.");
  }
}
export async function checkMonid() {
  if (!(await monid(["balance"])).balance) throw Error("monid needs auth");
}
const video = z.object({
  title: z.string(),
  url: z.url(),
  views: z.number(),
  channel: z.object({ name: z.string() }).optional(),
  author: z.object({ displayName: z.string().optional() }).optional(),
});
export async function creators(query: string) {
  const r = await monid([
    "run",
    "-p",
    "sft",
    "-e",
    "/free/youtube/search",
    "-i",
    JSON.stringify({ query: query.slice(0, 100), limit: 8 }),
    "--wait",
  ]);
  const bill = r.billing?.reportedCost;
  const amount =
    bill?.unit === "MICRO_DOLLAR" ? bill.value / 1e6 : r.price?.amount?.value;
  const cost =
    amount === undefined
      ? "unreported"
      : String(amount) + " " + (bill?.currency || r.price.amount.currency);
  const entry = {
    at: new Date().toISOString(),
    query,
    runId: r.runId,
    cost,
    count: r.output?.videos?.length,
    status: r.status,
  };
  if (!process.env.VERCEL) {
    await mkdir(".board", { recursive: true });
    await appendFile(".board/monid.jsonl", JSON.stringify(entry) + "\n");
  }
  console.info("monid", entry);
  if (r.status !== "COMPLETED") throw Error("monid search failed · " + cost);
  const videos = z.array(video).min(1).parse(r.output.videos).slice(0, 8);
  return { videos, cost, runId: r.runId };
}
export function ownedPosts(result: Record<string, unknown>) {
  const data =
    typeof result.result === "string" ? JSON.parse(result.result) : result;
  const post = z.object({
    status: z.string(),
    content: z.string(),
    platformPostUrl: z.url(),
    platform: z.string(),
    analytics: z.object({ views: z.number(), likes: z.number().optional() }),
  });
  const posts = z
    .array(z.unknown())
    .parse(data.posts)
    .flatMap((item) => {
      const p = post.safeParse(item);
      return p.success && p.data.status === "published" ? [p.data] : [];
    });
  if (!posts.length) throw Error("No published Zernio posts with view counts");
  return posts.slice(0, 10);
}

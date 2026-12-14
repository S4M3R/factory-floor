import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { checkMonid, creators, zernioToken } from "./sources";
import { monidURL, zernioURL, type Agent } from "./factory";

export type ServerSpec = Agent["tools"][number];
export async function withServer<T>(
  spec: ServerSpec,
  fn: (client: Client, tools: string[]) => Promise<T>,
) {
  if (!spec.url) throw Error("Missing MCP endpoint");
  const url = new URL(spec.url);
  const headers: Record<string, string> = {};
  const zernio = url.href === zernioURL;
  if (zernio) {
    if (spec.auth && spec.auth !== "env:MCP_ZERNIO_TOKEN")
      throw Error("Needs auth");
    headers.Authorization = "Bearer " + (await zernioToken());
  } else {
    const auth = spec.auth?.slice(4);
    const allowed = JSON.parse(process.env.FACTORY_MCP_ENDPOINTS || "{}");
    if (
      !Object.hasOwn(allowed, url.href) ||
      allowed[url.href] !== (auth ?? "") ||
      url.hostname.endsWith("zernio.com")
    )
      throw Error("External MCP disabled");
    if (auth && !process.env[auth]) throw Error("Needs auth");
    if (auth) headers.Authorization = "Bearer " + process.env[auth];
  }
  const client = new Client({ name: "factory-floor", version: "1.0.0" });
  const transport = new StreamableHTTPClientTransport(url, {
    requestInit: { headers, redirect: "error" },
    fetch: (input, init) =>
      fetch(input, {
        ...init,
        redirect: "error",
        signal: AbortSignal.timeout(15000),
      }),
  });
  try {
    await client.connect(transport);
    const { tools } = await client.listTools();
    return await fn(
      client,
      tools.map((t) => t.name).filter((name) => !zernio || isZernioRead(name)),
    );
  } finally {
    await client.close().catch(() => {});
  }
}
export const isZernioRead = (name: string) =>
  ["analytics_get_analytics", "posts_list"].includes(name);
export async function discover(spec: ServerSpec) {
  try {
    if (spec.url === monidURL) {
      await checkMonid();
      return {
        icons: [],
        status: "connected" as const,
        tools: ["youtube_search"],
      };
    }
    return await withServer(spec, async (client, tools) => ({
      icons:
        client
          .getServerVersion()
          ?.icons?.map((icon) => icon.src)
          .filter(
            (src) =>
              src.startsWith("https://") ||
              /^data:image\/(png|svg\+xml|webp|jpeg|gif);base64,/i.test(src) ||
              /^\/logos\/mcp\/[a-z]+\.svg$/.test(src),
          )
          .slice(0, 5) ?? [],
      status: "connected" as const,
      tools,
    }));
  } catch (e) {
    const message = String(e);
    return {
      status: /401|403|needs auth/i.test(message)
        ? ("needs auth" as const)
        : ("error" as const),
      tools: [] as string[],
      error: message.includes("disabled")
        ? "External MCP disabled"
        : "Check endpoint and auth",
    };
  }
}
export async function callTool(
  spec: ServerSpec,
  name: string,
  args: Record<string, unknown> = {},
) {
  if (spec.url === monidURL) {
    if (name !== "youtube_search" || typeof args.query !== "string")
      throw Error("Expected a YouTube search query");
    return creators(args.query);
  }
  return withServer(spec, async (client, tools) => {
    if (!tools.includes(name))
      throw Error(spec.name + " does not offer " + name);
    const result = await client.callTool({ name, arguments: args });
    if (result.isError) throw Error("MCP failed: " + name);
    if (result.structuredContent) return result.structuredContent;
    const item = Array.isArray(result.content) ? result.content[0] : null;
    if (item?.type !== "text") throw Error("Missing result for " + name);
    try {
      return JSON.parse(item.text);
    } catch {
      return item.text;
    }
  });
}

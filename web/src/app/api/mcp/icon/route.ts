import { siteIcon } from "@/lib/site-icon";
import { toolUrl } from "@/lib/factory";

export async function GET(req: Request) {
  const endpoint = new URL(req.url).searchParams.get("url");
  if (!endpoint?.startsWith("https://") || !toolUrl.safeParse(endpoint).success)
    return new Response(null, { status: 400 });
  const url = new URL(endpoint);
  // External endpoints are turned on by the operator, including site discovery.
  if (
    !Object.hasOwn(
      JSON.parse(process.env.FACTORY_MCP_ENDPOINTS || "{}"),
      url.href,
    )
  )
    return new Response(null, { status: 403 });
  const icon = await siteIcon(url.origin);
  if (!icon) return new Response(null, { status: 404 });
  return new Response(new Uint8Array(icon.bytes), {
    headers: {
      "Content-Type": icon.type,
      "Content-Security-Policy": "default-src 'none'; sandbox",
      "Cache-Control": "private, max-age=3600",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

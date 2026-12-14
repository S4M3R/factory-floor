import { lookup } from "node:dns/promises";
import { get } from "node:https";
import { Parser } from "htmlparser2";
import ipaddr from "ipaddr.js";

export function iconLinks(html: string, base: URL) {
  const links: { url: URL; score: number }[] = [];
  const parser = new Parser({
    onopentag(tag, attrs) {
      if (
        tag !== "link" ||
        !/(^|\s)(icon|apple-touch-icon)(\s|$)/i.test(attrs.rel ?? "") ||
        !attrs.href ||
        !URL.canParse(attrs.href, base)
      )
        return;
      const url = new URL(attrs.href, base);
      if (url.protocol !== "https:") return;
      const type = (attrs.type ?? "") + " " + url.pathname;
      const size = Math.max(
        0,
        ...(attrs.sizes ?? "").split(/\s+/).map((v) => parseInt(v) || 0),
      );
      const score = /svg/i.test(type)
        ? 1e7
        : /png/i.test(type)
          ? 1e5 + Math.min(size, 99999)
          : size;
      links.push({ url, score });
    },
  });
  parser.end(html);
  return [
    ...links.sort((a, b) => b.score - a.score).map((l) => l.url),
    new URL("/favicon.ico", base),
  ];
}
type Resource = { bytes: Buffer; type: string; url: URL };
// Fetch only public HTTPS resources. Pin the resolved address, including on redirects.
// Never send the MCP's credentials or cookies to an icon host.
async function read(
  url: URL,
  signal: AbortSignal,
  redirects = 2,
): Promise<Resource> {
  if (url.protocol !== "https:" || url.port || url.username || url.password)
    throw Error("Invalid site");
  const host = url.hostname.replace(/^\[|\]$/g, "");
  const { address, family } = await lookup(host);
  if (ipaddr.process(address).range() !== "unicast")
    throw Error("Non-public host");
  return new Promise((resolve, reject) => {
    const req = get(
      url,
      {
        signal,
        agent: false,
        family,
        lookup: (_, opts, cb) => cb(null, address, family),
      },
      async (res) => {
        try {
          const status = res.statusCode ?? 0;
          if (
            status >= 300 &&
            status < 400 &&
            res.headers.location &&
            redirects
          ) {
            res.destroy();
            return resolve(
              read(new URL(res.headers.location, url), signal, redirects - 1),
            );
          }
          if (status !== 200) throw Error("No site icon");
          const parts: Buffer[] = [];
          let size = 0;
          for await (const chunk of res) {
            size += chunk.length;
            if (size > 1024 * 1024) throw Error("Response too large");
            parts.push(chunk);
          }
          resolve({
            url,
            type: (res.headers["content-type"] ?? "").split(";")[0],
            bytes: Buffer.concat(parts),
          });
        } catch (e) {
          res.destroy();
          reject(e);
        }
      },
    );
    req.on("error", reject);
  });
}
const cache = new Map<
  string,
  { until: number; resource: Promise<Resource | undefined> }
>();
async function resolveSite(origin: string, fetchFile: typeof read) {
  const signal = AbortSignal.timeout(5500);
  const home = new URL(origin);
  const page = await fetchFile(home, signal).catch(() => undefined);
  const candidates = iconLinks(page?.bytes.toString() ?? "", page?.url ?? home);
  for (const url of [
    ...candidates.slice(0, -1).slice(0, 4),
    candidates.at(-1)!,
  ]) {
    if (signal.aborted) break;
    const icon = await fetchFile(url, signal).catch(() => undefined);
    if (
      icon?.bytes.length &&
      /^image\/(svg\+xml|png|webp|jpeg|gif|x-icon|vnd.microsoft.icon)$/i.test(
        icon.type,
      )
    )
      return icon;
  }
}
export function siteIcon(origin: string, fetchFile = read) {
  const hit = cache.get(origin);
  if (hit && hit.until > Date.now()) return hit.resource;
  if (cache.size >= 64) cache.delete(cache.keys().next().value!);
  const resource = resolveSite(origin, fetchFile);
  cache.set(origin, { until: Date.now() + 3600000, resource });
  return resource;
}

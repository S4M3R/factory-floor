import { test } from "node:test";
import assert from "node:assert/strict";
import { iconLinks, siteIcon } from "../src/lib/site-icon";
import { toolIcon } from "../src/lib/factory";
test("Site icons prefer SVG then large PNG, resolve relative links and ignore unrelated elements", () => {
  const links = iconLinks(
    `<link rel="shortcut icon" href="/tiny.png" sizes="16x16">
 <link href="https://static.example.com/big.png" rel="icon" sizes="32x32 512x512">
 <link rel="stylesheet" href="/skin.css"><link rel="icon" href="mark.svg">
 <link rel="icon" href="file:///bad.svg">`,
    new URL("https://example.com/home/"),
  );
  assert.deepEqual(
    links.map((l) => l.href),
    [
      "https://example.com/home/mark.svg",
      "https://static.example.com/big.png",
      "https://example.com/tiny.png",
      "https://example.com/favicon.ico",
    ],
  );
  assert.ok(toolIcon.safeParse("/logos/mcp/zernio.svg").success);
  assert.ok(!toolIcon.safeParse("javascript:alert(1)").success);
});
test("Discovery caches a domain's logo and retries a broken preferred image", async () => {
  const calls: string[] = [];
  const fetchFile = async (url: URL) => {
    calls.push(url.pathname);
    if (url.pathname === "/bad.svg") throw Error("404");
    return {
      url,
      type: url.pathname === "/" ? "text/html" : "image/png",
      bytes: Buffer.from(
        url.pathname === "/"
          ? '<link rel="icon" href="/bad.svg"><link rel="icon" sizes="128x128" href="/ok.png">'
          : "test icon",
      ),
    };
  };
  const first = await siteIcon("https://example.invalid", fetchFile);
  const second = await siteIcon("https://example.invalid", fetchFile);
  assert.ok(first);
  assert.equal(first.url.pathname, "/ok.png");
  assert.equal(first, second);
  assert.deepEqual(calls, ["/", "/bad.svg", "/ok.png"]);
});

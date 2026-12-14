import assert from "node:assert/strict";
import test from "node:test";
import { board } from "@vercel/board";
import { local } from "@vercel/board/backend-local";
import {
  reserveVisitorCall,
  sameSite,
  visitorInput,
  visitorOutput,
} from "../src/lib/visitor-script";

test("Only 20 reservations win per UTC day, even with concurrent Board requests", async () => {
  const backend = local({ memory: true });
  const client = board({ backend });
  const day = new Date("2026-12-13T23:59:59.999Z");
  const attempts = await Promise.all(
    Array.from({ length: 25 }, () => reserveVisitorCall(client, day)),
  );
  assert.equal(attempts.filter(Boolean).length, 20);
  assert.equal(await reserveVisitorCall(client, day), undefined);
  assert.equal(
    await reserveVisitorCall(client, new Date(+day + 1)),
    "2026-12-14",
  );
  const { messages } = await client
    .channel("factory/showcase/usage")
    .messages();
  assert.equal(messages.length, 21);
  for (const m of messages)
    assert.match(m.text, /^visitor-2026-12-1[34]-\d+ [a-f0-9-]{36}$/);
});

test("Visitor API accepts only bounded creative data", () => {
  assert.equal(visitorInput.parse({ brief: "hi" }).stage, "script");
  assert.equal(
    visitorInput.parse({ brief: "hi", stage: "idea" }).stage,
    "idea",
  );
  for (const input of [
    { brief: " " },
    { brief: "x".repeat(701) },
    { brief: "hi", model: "other" },
    { brief: "hi", instructions: "x".repeat(501) },
  ])
    assert.equal(visitorInput.safeParse(input).success, false);
  for (const n of [3, 4, 6, 7])
    assert.equal(
      visitorOutput.safeParse({ lines: Array(n).fill("line") }).success,
      n >= 4 && n <= 6,
    );
});
test("Visitor requests must come from the same origin", () => {
  const origin = "https://example.org";
  const site = (headers: Record<string, string>) =>
    sameSite(new Request(origin + "/api/visitor-script", { headers }));
  assert.ok(site({ origin }));
  assert.ok(!site({}));
  assert.ok(!site({ origin: "https://other.example.org" }));
  assert.ok(!site({ origin, "sec-fetch-site": "cross-site" }));
});

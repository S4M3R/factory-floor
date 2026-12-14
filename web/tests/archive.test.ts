import assert from "node:assert/strict";
import test from "node:test";
import { archived } from "../src/lib/archive";

test("production reset retains history in preview and accepts new work on the boundary", () => {
  const before = "2026-12-13T22:00:00Z";
  const m = { channel: "factory/content/ideas", createdAt: "2026-12-13T21:59:59Z" };
  assert.equal(archived(m, "production", before), true);
  assert.equal(archived(m, "preview", before), false);
  assert.equal(archived(m, "production", ""), false);
  assert.equal(archived({ ...m, createdAt: before }, "production", before), false);
  assert.equal(archived({ ...m, channel: "general" }, "production", before), false);
});

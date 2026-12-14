import test from "node:test";
import assert from "node:assert/strict";
import { content } from "../src/lib/content";
import { guestCommand } from "../src/lib/voice/guest-command";
import { applyPlan } from "../src/lib/voice/changes";

test("Guest command examples use the real editor plans", () => {
  const f = content();
  const run = (input: string) => applyPlan(f, guestCommand(f, input)!).factory;
  assert.ok(
    run("Add channel drafts").nodes.some(
      (n) => n.type === "channel" && n.path === "factory/content/drafts",
    ),
  );
  assert.equal(
    run("Add a Droid to watch ideas").edges.length,
    f.edges.length + 1,
  );
  assert.deepEqual(run("Arrange in a grid").edges, f.edges);
  assert.ok(
    run("Add note: Check the cut").nodes.some(
      (n) => n.type === "note" && n.text === "Check the cut",
    ),
  );
});
test("Guest commands honor explicit targets and never guess removals", () => {
  const f = content();
  assert.equal(guestCommand(f, "remove this"), undefined);
  assert.deepEqual(guestCommand(f, "delete this", "ideas")?.changes, [
    { op: "remove", id: "ideas" },
  ]);
  assert.equal(
    guestCommand(f, "daily at 10am", "script-droid")?.changes[0]?.op,
    "schedule",
  );
  assert.equal(guestCommand(f, "don't add a watcher to ideas"), undefined);
});

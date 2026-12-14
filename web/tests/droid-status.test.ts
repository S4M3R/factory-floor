import test from "node:test";
import assert from "node:assert/strict";
import { droidStatus } from "../src/lib/droid-status";
import { footage } from "../src/lib/recording";

const task = {
  id: "task",
  state: "claimed",
  path: footage,
  text: "Make a video",
  createdAt: "2026-12-13T20:00:00Z",
  epoch: 2,
};
const attempt = {
  title: task.text,
  taskId: task.id,
  epoch: 2,
  step: "Rendering H.264",
  logs: [],
  sessionId: "session",
};
const runtime = {
  running: true,
  cloud: true,
  id: "run",
  tasks: { task: attempt },
};

test("only the matching Board claim can show its Droid session", () => {
  assert.equal(droidStatus(task, runtime).attempt?.sessionId, "session");
  assert.equal(droidStatus({ ...task, epoch: 3 }, runtime).attempt, undefined);
  assert.equal(
    droidStatus({ ...task, id: "another" }, runtime).attempt,
    undefined,
  );
  const reopened = droidStatus({ ...task, state: "ready" }, runtime);
  assert.equal(reopened.headline, "Not picked up");
  assert.equal(reopened.attempt, undefined);
});

test("text-only footage reports a setup failure even without historical session data", () => {
  const failed = {
    ...task,
    state: "failed",
    result: "Add a clip or a Google Drive link to this task.",
  };
  assert.equal(droidStatus(failed, undefined).missing, true);
  assert.equal(
    droidStatus({ ...failed, result: "Render failed" }, undefined).missing,
    false,
  );
});

test("manual video briefs stand alone while recording handoffs require media", async () => {
  const { textOnlyBrief } = await import("../src/lib/recording");
  assert.ok(
    textOnlyBrief(
      { factory: "content" },
      "Make an original short without footage",
    ),
  );
  assert.ok(!textOnlyBrief({ "factory.clip": "missing" }, "Script"));
  assert.ok(!textOnlyBrief({ source: "recording" }, "Script"));
  assert.ok(!textOnlyBrief({}, "  "));
});

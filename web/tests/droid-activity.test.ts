import test from "node:test";
import assert from "node:assert/strict";
import { board } from "@vercel/board";
import { local } from "@vercel/board/backend-local";
import { indexActivity, type Run } from "../src/lib/control";
import { mergeMessage } from "../src/lib/board";
import { blank, type Snapshot } from "../src/lib/live";

test("Droid activity binds to a Board claim and keeps separate tasks with identical titles", async () => {
  const b = board({ backend: local({ memory: true }) });
  const path = "factory/content/footage";
  const title = "Make a video";
  const first = await b.tasks.create(path, title);
  const second = await b.tasks.create(path, title);
  const droid = b.as("edit-droid");
  const firstClaim = await droid.tasks.claim(first.task.id);
  const retry = await firstClaim
    .release()
    .then(() => droid.tasks.claim(first.task.id));
  const data: Snapshot = { ...blank, tasks: [], posts: {} };
  mergeMessage(data, "editing", [path], new Map(), retry.task);
  assert.equal(data.tasks[0].epoch, retry.epoch);
  assert.ok(retry.epoch > firstClaim.epoch);
  assert.ok(!JSON.stringify(data).includes(retry.token));

  const state: Run = { cloud: true, running: true, id: "run" };
  const old = {
    title,
    logs: [],
    step: "Stopped",
    taskId: first.task.id,
    epoch: firstClaim.epoch,
  };
  const latest = { ...old, step: "Rendering H.264", epoch: retry.epoch };
  // A late error from the old lease can arrive after a retry.
  indexActivity(state, "edit-droid", old);
  indexActivity(state, "edit-droid", latest);
  indexActivity(state, "edit-droid", { ...latest, step: "Picked up" });
  const other = {
    ...old,
    taskId: second.task.id,
    step: "Completed",
    finishedAt: new Date().toISOString(),
  };
  indexActivity(state, "edit-droid", other);
  assert.deepEqual(state.tasks, {
    [first.task.id]: latest,
    [second.task.id]: other,
  });
  assert.equal(state.sandboxes?.["edit-droid"], latest);
  await retry.release();
});

test("Older inspector reports remain visible without being matched by task title", () => {
  const state: Run = { cloud: true, running: true, id: "run" };
  const report = { title: "Make a video", logs: [], step: "Rendered" };
  indexActivity(state, "edit-droid", report);
  assert.deepEqual(state.tasks, {});
  assert.equal(state.sandboxes?.["edit-droid"], report);
});

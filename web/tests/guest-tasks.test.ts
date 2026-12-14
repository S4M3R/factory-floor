import assert from "node:assert/strict";
import test from "node:test";
import { content } from "../src/lib/content";
import { changeTasks } from "../src/lib/guest-tasks";
import { blank, summarize } from "../src/lib/live";
import { isApproval } from "../src/lib/queue";

const request = {
  action: "create",
  id: "first",
  factory: "content",
  path: "factory/content/ideas",
  text: "Test a game",
};
test("Visitors can request review, reply, and pass their own task to the next queue once", () => {
  const f = content();
  const start = changeTasks([], [f], request);
  const tasks = changeTasks(start, [f], {
    ...request,
    action: "reply",
    text: "Test reply",
  });
  assert.equal(isApproval(tasks[0]), true);
  assert.equal(tasks[0].assignee, "Agustin");
  assert.deepEqual(tasks[0].comments, ["Test reply"]);
  const approve = { ...request, action: "approve" };
  const finished = changeTasks(tasks, [f], approve);
  assert.equal(finished[0].state, "completed");
  assert.equal(finished[1].path, "factory/content/approved");
  assert.deepEqual(finished[1].needs, [request.id]);
  assert.equal(finished[1].text, request.text);
  assert.equal(finished[1].state, "ready");
  assert.equal(
    summarize(f, { ...blank, tasks: finished, now: Date.now() }).queues.get(
      "approved",
    )?.count,
    1,
  );
  assert.throws(() => changeTasks(finished, [f], approve), /already closed/);
});

test("Removed outputs cannot receive approvals, rejection keeps the reason and no follow-up", () => {
  const f = content();
  const tasks = changeTasks([], [f], request);
  f.edges = f.edges.filter((e) => e.source !== "agustin");
  assert.throws(
    () => changeTasks(tasks, [f], { ...request, action: "approve" }),
    /output channel/,
  );
  assert.throws(
    () =>
      changeTasks(tasks, [f], {
        ...request,
        action: "reply",
        path: "factory/content/approved",
      }),
    /no longer exists/,
  );
  const rejected = changeTasks(tasks, [f], {
    ...request,
    action: "cancel",
    text: "Needs more work",
  });
  assert.equal(rejected.length, 1);
  assert.equal(rejected[0].state, "canceled");
  assert.equal(rejected[0].result, "Needs more work");
});

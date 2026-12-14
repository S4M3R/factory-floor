import assert from "node:assert/strict";
import test from "node:test";
import { blank, summarize, type Task } from "../src/lib/live";
import { content } from "../src/lib/content";
import {
  queueFace,
  reviewOrder,
  reviewLink,
  isApproval,
} from "../src/lib/queue";

const now = new Date(2026, 11, 13, 16).getTime();
function queue(tasks: (Partial<Task> & { state: string })[]) {
  return summarize(content(), {
    ...blank,
    now,
    tasks: tasks.map((t, i) => ({
      id: String(i),
      path: "factory/content/ideas",
      text: "A",
      createdAt: new Date(now - (i + 1) * 60000).toISOString(),
      ...t,
    })),
  }).queues.get("ideas")!;
}
test("Quiet rows use completion times and keep their distinctive text", () => {
  const q = queue([
    {
      state: "completed",
      createdAt: new Date(now - 86400000).toISOString(),
      text: "Research snapshot · support calls",
      completedAt: new Date(now - 60000).toISOString(),
    },
    {
      state: "completed",
      text: "Research snapshot · creator scan",
      completedAt: new Date(now - 3600000).toISOString(),
    },
    { state: "canceled" },
  ]);
  const face = queueFace(q);
  assert.equal(q.doneToday, 2);
  assert.ok(face.quiet);
  assert.deepEqual(face.metrics, []);
  assert.deepEqual(
    face.rows.map((r) => [r.label, r.fact]),
    [
      ["support calls", "1m"],
      ["creator scan", "1h"],
    ],
  );
});
test("Active rows exclude history and show claims, approvals and overflow", () => {
  const q = queue([
    { state: "blocked", kind: "awaiting_approval" },
    { state: "claimed", actor: "user+writer" },
    { state: "ready", assignee: "someone" },
    { state: "completed" },
    { state: "failed" },
  ]);
  const face = queueFace(q);
  assert.deepEqual(
    face.metrics.map((m) => m.label),
    ["waiting for you", "ready", "claimed"],
  );
  assert.equal(face.more, 1);
  assert.equal(face.rows[1].fact, "writer");
  assert.notEqual(face.rows[0].label, face.rows[1].label);
  assert.equal(q.counts.failed, 1);
  assert.equal(queue([{ state: "claimed" }]).count, 0);
  assert.equal(queueFace(queue([])).rows.length, 0);
});

test("Human reviews prioritize actionable tasks and preserve owner deep links", () => {
  const q = queue([
    { state: "blocked" },
    {
      state: "blocked",
      kind: "awaiting_approval",
      managedBy: "the preview editor",
      ownerUrl: "https://preview.vercel.app",
    },
    { state: "blocked", kind: "awaiting_approval" },
    { state: "completed", kind: "awaiting_approval" },
  ]);
  assert.equal(q.waitingForYou, 1);
  assert.equal(q.active.filter(isApproval).length, 2);
  const [local, preview] = reviewOrder(q.tasks);
  assert.equal(local.id, "2");
  assert.equal(reviewLink(local), undefined);
  assert.equal(reviewLink(preview), "https://preview.vercel.app/?review=1");
  assert.equal(reviewOrder(q.tasks, preview.id)[0].id, "1");
  assert.equal(isApproval(q.completed[0]), false);
});

test("User-owned ready tasks count once as decisions only on a person input", () => {
  const managedBy = "its original Board account";
  const q = queue([
    { state: "ready", managedBy },
    { state: "ready", managedBy, assignee: "other" },
    { state: "ready", managedBy: "the preview editor" },
    { state: "ready", managedBy, path: "factory/content/approved" },
  ]);
  assert.equal(q.waitingForYou, 1);
  assert.equal(q.tasks.filter(isApproval).length, 1);
  assert.equal(q.tasks[0].readyReview, "#approved");
  assert.deepEqual(
    queueFace(q).metrics.map((m) => m.count),
    [1, 2],
  );
});

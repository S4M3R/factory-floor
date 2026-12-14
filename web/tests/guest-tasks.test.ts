import assert from "node:assert/strict";
import test from "node:test";
import {
  attachmentUrl,
  registerGuestVideo,
  releaseGuestVideo,
  showcaseUrl,
} from "../src/lib/video";
import { content } from "../src/lib/content";
import {
  changeTasks,
  mergeGuestTasks,
  saveGuestVideo,
} from "../src/lib/guest-tasks";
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

const videoId = "showcase-05e838d2-a8f1-43dd-94fc-cae6f0fbd12d";
test("Showcase files use public paths only for matching task and video IDs", () => {
  assert.equal(
    attachmentUrl(videoId, videoId),
    "/showcase/" + videoId + ".mp4",
  );
  assert.match(attachmentUrl("msg_private", videoId), /^\/api\/thread\?/);
  for (const invalid of [
    videoId + "x",
    videoId.toUpperCase(),
    videoId.slice(1),
    videoId + "/../file",
    "showcase-123",
  ]) {
    assert.equal(showcaseUrl(invalid, invalid), undefined);
  }
});
test("Public reel history refreshes without losing local replies or duplicating tasks", () => {
  const f = content();
  const published = {
    id: videoId,
    text: "Finished challenge",
    state: "completed",
    createdAt: "2026-12-13T20:00:00Z",
    path: "factory/content/videos",
    video: { id: videoId, name: "first.mp4", type: "video/mp4" },
  };
  const tasks = mergeGuestTasks(changeTasks([], [f], request), [published]);
  const replied = changeTasks(tasks, [f], {
    action: "reply",
    factory: "content",
    id: videoId,
    path: published.path,
    text: "Good cut",
  });
  const refreshed = mergeGuestTasks(replied, [
    { ...published, text: "Published challenge" },
  ]);
  assert.equal(refreshed.length, 2);
  assert.equal(refreshed[0].id, request.id);
  assert.equal(refreshed[1].text, "Published challenge");
  assert.deepEqual(refreshed[1].comments, ["Good cut"]);
  assert.deepEqual(mergeGuestTasks(refreshed, []), [tasks[0]]);
});

test("Guest exports are restricted to their own playable blob and use fresh object URLs", async (t) => {
  const id = "guest-video-" + crypto.randomUUID();
  const blob = new Blob(["clip"], { type: "video/webm;codecs=vp9" });
  t.after(() => releaseGuestVideo(id));
  assert.throws(() => registerGuestVideo(videoId, blob), /Invalid/);
  assert.throws(
    () => registerGuestVideo(id, new Blob(["hi"], { type: "text/html" })),
    /Invalid/,
  );
  assert.equal(attachmentUrl(id, id), "");
  registerGuestVideo(id, blob);
  const original = attachmentUrl(id, id);
  assert.match(original, /^blob:/);
  assert.equal(attachmentUrl("other", id), "");
  assert.equal(await (await fetch(original)).text(), "clip");
  registerGuestVideo(id, blob);
  assert.notEqual(attachmentUrl(id, id), original);
  await assert.rejects(fetch(original));
  releaseGuestVideo(id);
  assert.equal(showcaseUrl(id, id), undefined);
  await assert.rejects(
    saveGuestVideo(blank, blob, "Final", "videos"),
    /visitor workspace/,
  );
});

test("Tab queue retains local videos and drops stale or untrusted attachment IDs", () => {
  const id = "guest-video-" + crypto.randomUUID();
  const clip = {
    id,
    comments: [],
    path: "factory/content/videos",
    createdAt: new Date().toISOString(),
    text: "Final",
    state: "ready",
    video: { id, name: "export.mp4", type: "video/mp4" },
  };
  assert.deepEqual(mergeGuestTasks([clip], []), [clip]);
  assert.deepEqual(
    mergeGuestTasks([{ ...clip, video: { ...clip.video, id: "private" } }], []),
    [],
  );
});

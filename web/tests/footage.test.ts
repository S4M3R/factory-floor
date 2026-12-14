import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { footage } from "../src/lib/recording";

test("Upload attaches once and resumes only a task needing recovery", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "floor-clip-test-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  process.env.FACTORY_LOCAL = "1";
  process.env.FACTORY_LOCAL_DIR = join(dir, "board");
  process.env.FACTORY_WEBHOOK_DIR = join(dir, "private");
  delete process.env.VERCEL;
  const { team } = await import("../src/lib/board");
  const { POST } = await import("../src/app/api/footage/route");
  const file = await team.upload({
    name: "recording.mp4",
    type: "video/mp4",
    data: new Uint8Array([0, 0, 0, 24, 102, 116, 121, 112]),
  });
  // Only the cloud signed-upload exchange is outside the local Board SDK.
  const upload = t.mock.method(team, "request", async () =>
    Response.json({ attachment: file }),
  );
  function finish(task: string) {
    return POST(
      new Request("http://localhost/api/footage", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ task, upload: crypto.randomUUID() }),
      }),
    );
  }
  for (const state of ["ready", "failed", "blocked"]) {
    const { task } = await team.tasks.create(footage, {
      text: "Manual recording",
      labels: state === "blocked" ? { "factory.clip": "missing" } : {},
    });
    if (state === "failed") {
      const claim = await team.tasks.claim(task.id);
      await claim.fail("Missing recording");
    }
    if (state === "blocked") await team.tasks.block(task.id, "Needs media");
    assert.equal((await finish(task.id)).status, 200);
    assert.equal((await finish(task.id)).status, 409);
    const { message, replies } = await team.thread(task.id);
    assert.equal(message.task?.state, "ready");
    assert.equal(message.labels["factory.clip"], "board");
    assert.equal(replies.length, 1);
    assert.equal(replies[0].attachments[0].id, file.id);
  }
  const existing = await team.tasks.create(footage, "Already attached");
  await team.reply(existing.task.id, { text: "video", attachments: [file] });
  assert.equal((await finish(existing.task.id)).status, 409);
  const taken = await team.tasks.create(footage, "Already claimed");
  await team.tasks.claim(taken.task.id);
  assert.equal((await finish(taken.task.id)).status, 409);
  assert.equal(upload.mock.callCount(), 3);
});

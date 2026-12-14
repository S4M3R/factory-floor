import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { footage } from "../src/lib/recording";
import { content } from "../src/lib/content";

test("Re-render creates a separate edit from the original clip and rejects stale requests", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "floor-rerender-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  process.env.FACTORY_LOCAL = "1";
  process.env.FACTORY_LOCAL_DIR = join(dir, "board");
  process.env.FACTORY_WEBHOOK_DIR = join(dir, "private");
  delete process.env.VERCEL;
  const { team, save } = await import("../src/lib/board");
  const { POST } = await import("../src/app/api/tasks/route");
  await save(team, { ...content(), id: "editing" });
  const file = await team.upload({
    name: "recording.mov",
    type: "video/quicktime",
    data: new Uint8Array([1, 2, 3]),
  });
  const output = await team.upload({
    name: "factory-cut.mp4",
    type: "video/mp4",
    data: new Uint8Array([4, 5, 6]),
  });
  const { task } = await team.tasks.create(footage, {
    text: "Original script",
    labels: { "factory.clip": "board", "factory.render": output.id },
  });
  await team.reply(task.id, {
    text: "Recording attached",
    attachments: [file],
  });
  await team.reply(task.id, {
    text: "Rendered with Droid",
    attachments: [output],
  });
  const run = async (version: number, requestId = crypto.randomUUID()) =>
    POST(
      new Request("http://localhost/api/tasks", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          action: "rerender",
          path: footage,
          id: task.id,
          version,
          requestId,
          factory: "editing",
        }),
      }),
    );
  const claim = await team.tasks.claim(task.id);
  assert.equal((await run(claim.task.version)).status, 400);
  await claim.complete("Previous edit");
  const { message } = await team.thread(task.id);
  assert.equal((await run(message.version - 1)).status, 400);
  const request = crypto.randomUUID();
  const response = await run(message.version, request);
  const data = await response.json();
  assert.equal(response.status, 200, JSON.stringify(data));
  assert.equal(
    (await (await run(message.version, request)).json()).id,
    data.id,
  );
  assert.notEqual((await (await run(message.version)).json()).id, data.id);
  const next = (await team.thread(data.id)).message;
  assert.equal(next.text, message.text);
  assert.equal(next.task?.state, "ready");
  assert.deepEqual(next.task?.needs, [task.id]);
  assert.equal(next.attachments.length, 0);
  assert.equal(next.labels["factory.rerender"], task.id);
  assert.equal(next.labels["factory.recording"], file.id);
  const { recordingSource, rerenderClip } = await import("../agents/footage");
  assert.deepEqual(await recordingSource(next.id), {
    kind: "board",
    id: file.id,
  });
  assert.deepEqual(await rerenderClip(next, []), {
    source: task.id,
    id: file.id,
  });
  await assert.rejects(
    rerenderClip({ ...next, task: { ...next.task!, needs: [] } }, []),
    /dependency/,
  );
  await assert.rejects(
    rerenderClip(
      { ...next, labels: { ...next.labels, "factory.recording": output.id } },
      [],
    ),
    /unavailable/,
  );
  await assert.rejects(
    rerenderClip({ ...next, task: { ...next.task!, owner: "foreign" } }, []),
    /owner/,
  );
  assert.equal(next.labels["factory.render"], undefined);
  assert.equal(next.labels["factory.worker"], "edit-droid");
  assert.equal((await team.thread(task.id)).message.task?.state, "completed");
});

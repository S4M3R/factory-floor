import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

test("Board videos support seeking only through their own live thread", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "floor-playback-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  process.env.FACTORY_LOCAL = "1";
  process.env.FACTORY_LOCAL_DIR = join(dir, "board");
  process.env.FACTORY_WEBHOOK_DIR = join(dir, "private");
  const { team } = await import("../src/lib/board");
  const { GET, HEAD } = await import("../src/app/api/thread/route");
  const data = new Uint8Array([0, 1, 2, 3, 4, 5, 6, 7]);
  const upload = (name: string, type: string) =>
    team.upload({ name, type, data });
  const mp4 = await upload("factory-cut.mp4", "video/mp4");
  const { task } = await team.tasks.create("factory/content/videos", {
    text: "Review",
    attachments: [mp4],
  });
  const url = "http://localhost/api/thread?id=" + task.id;
  const base = url + "&file=" + mp4.id;
  const request = (range: string) =>
    GET(new Request(base, { headers: { range } }));
  const download = t.mock.method(team, "download");
  const head = await HEAD(new Request(base, { method: "HEAD" }));
  assert.equal(head.status, 200);
  assert.equal(head.body, null);
  assert.equal(head.headers.get("Content-Length"), "8");
  assert.equal(head.headers.get("Accept-Ranges"), "bytes");
  assert.equal(head.headers.get("X-Content-Type-Options"), "nosniff");
  for (const range of ["bytes=8-", "bytes=-0", "bytes=6-2", "bytes=1-2,4-5"]) {
    const res = await request(range);
    assert.equal(res.status, 416);
    assert.equal(res.headers.get("Content-Range"), "bytes */8");
  }
  const { task: unrelated } = await team.tasks.create(
    "factory/content/videos",
    "Another video",
  );
  assert.equal(
    (await GET(new Request(base.replace(task.id, unrelated.id)))).status,
    404,
  );
  assert.equal(download.mock.callCount(), 0);
  const full = await GET(new Request(base));
  assert.equal(full.status, 200);
  assert.equal(full.headers.get("Content-Type"), "video/mp4");
  assert.match(full.headers.get("Content-Disposition")!, /^inline/);
  assert.deepEqual(new Uint8Array(await full.arrayBuffer()), data);
  for (const [range, start, end] of [
    ["bytes=0-1", 0, 1],
    ["bytes=3-", 3, 7],
    ["bytes=-2", 6, 7],
    ["bytes=2-40", 2, 7],
  ] as const) {
    const res = await request(range);
    assert.equal(res.status, 206);
    assert.equal(res.headers.get("Content-Range"), `bytes ${start}-${end}/8`);
    assert.equal(res.headers.get("Content-Length"), String(end - start + 1));
    assert.deepEqual(
      new Uint8Array(await res.arrayBuffer()),
      data.slice(start, end + 1),
    );
  }
  for (const [name, type] of [
    ["clip.webm", "video/webm"],
    ["clip.mov", "video/quicktime"],
    ["factory-cut.mp4", "text/html"],
  ]) {
    const file = await upload(name, type);
    await team.reply(task.id, { text: "reply", attachments: [file] });
    const entries = await (await GET(new Request(url))).json();
    assert.equal(entries.at(-1).files[0].type, type);
    const res = await GET(new Request(url + "&file=" + file.id));
    const video = type.startsWith("video/");
    assert.equal(
      res.headers.get("Content-Type"),
      video ? type : "application/octet-stream",
    );
    assert.ok(
      res.headers
        .get("Content-Disposition")
        ?.startsWith(video ? "inline" : "attachment"),
    );
    await res.body?.cancel();
  }
});

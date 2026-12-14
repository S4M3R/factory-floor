import test from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer } from "node:http";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { content } from "../src/lib/content";
import { remove } from "../src/lib/factory";

test("Server-only webhook, loopback test, queue tick, duplicate tick and removal", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "floor-webhook-test-"));
  process.env.FACTORY_LOCAL = "1";
  process.env.FACTORY_LOCAL_DIR = join(dir, "board");
  process.env.FACTORY_WEBHOOK_DIR = join(dir, "private");
  for (const k of ["KV_REST_API_URL", "UPSTASH_REDIS_REST_URL", "VERCEL"])
    delete process.env[k];
  const { team, save, latest } = await import("../src/lib/board");
  const { POST } = await import("../src/app/api/personal-webhook/route");
  const { wakePersonal } = await import("../src/lib/webhook");
  const received: unknown[] = [];
  const key = crypto.randomUUID();
  const echo = createServer(async (req, res) => {
    let text = "";
    for await (const chunk of req) text += chunk;
    received.push({
      auth: req.headers.authorization,
      method: req.method,
      body: JSON.parse(text),
    });
    res.end(key);
  });
  echo.listen(0, "127.0.0.1");
  await once(echo, "listening");
  t.after(async () => {
    echo.close();
    await rm(dir, { recursive: true, force: true });
  });
  const address = echo.address();
  assert.ok(address && typeof address !== "string");
  const url = "http://127.0.0.1:" + address.port + "/sensitive";
  const channel = "factory/content/people/agustin";
  const input = { factory: "content", agent: "grok-bot", channel };
  async function request(action: string, extra: object = {}) {
    const res = await POST(
      new Request("http://localhost/api/personal-webhook", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...input, action, ...extra }),
      }),
    );
    const data = await res.text();
    assert.ok(!data.includes(url) && !data.includes(key));
    return JSON.parse(data);
  }
  const f = await save(team, content());
  await team.tasks.create(channel, "Pre-existing");
  assert.ok((await request("save", { url: "https://127.0.0.1", key })).error);
  assert.deepEqual(await request("save", { url, key }), { configured: true });
  assert.deepEqual(await request("status"), { configured: true });
  assert.deepEqual(await request("test"), { configured: true });
  const { task } = await team.tasks.create(
    channel,
    "# New work\nPrivate details",
  );
  await team.tasks.create("factory/content/scripts", "Another queue");
  await Promise.all([wakePersonal(team), wakePersonal(team)]);
  await wakePersonal(team);
  assert.deepEqual(received, [
    {
      auth: "Bearer " + key,
      method: "POST",
      body: { id: "test", channel, title: "Factory Floor webhook test" },
    },
    {
      auth: "Bearer " + key,
      method: "POST",
      body: { id: task.id, channel, title: "New work" },
    },
  ]);
  assert.deepEqual(await latest(team, "content"), f);
  await save(team, remove(f, "grok-bot"));
  assert.deepEqual(await request("status"), { configured: false });
});

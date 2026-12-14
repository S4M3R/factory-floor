import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { connect, emptyFactory, makeAgent, remove } from "../src/lib/factory";
import { presence } from "../src/lib/live";

test("A personal MCP client can join, work only its wired queues, renew and hand off, then lose access", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "floor-mcp-test-"));
  process.env.FACTORY_LOCAL = "1";
  process.env.FACTORY_LOCAL_DIR = join(dir, "board");
  process.env.FACTORY_WEBHOOK_DIR = join(dir, "private");
  for (const k of ["KV_REST_API_URL", "UPSTASH_REDIS_REST_URL", "VERCEL"])
    delete process.env[k];
  const { team, save, snapshot } = await import("../src/lib/board");
  const { POST } = await import("../src/app/mcp/[factory]/[agent]/route");
  const { POST: manage } = await import("../src/app/api/personal-access/route");
  const f = emptyFactory("review");
  const agent = makeAgent("test-client", "Board helper", "other", 0, 0);
  const channel = "factory/review/in";
  f.nodes.push(
    agent,
    { type: "channel", x: 10, y: 30, id: "in", path: channel },
    { type: "channel", x: 50, y: 30, id: "out", path: "factory/review/out" },
  );
  const wired = connect(connect(f, "in", agent.id), agent.id, "out");
  const saved = await save(team, wired);
  const target = { factory: f.id, agent: agent.id };
  const url = new URL("http://127.0.0.1/mcp/review/test-client");
  const call = (req: Request) => POST(req, { params: Promise.resolve(target) });
  const keyAction = async (action: string) =>
    (
      await manage(
        new Request("http://127.0.0.1/api/personal-access", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ ...target, action }),
        }),
      )
    ).json();
  const { key } = await keyAction("issue");
  assert.deepEqual(await keyAction("status"), { configured: true });
  assert.equal((await call(new Request(url, { method: "POST" }))).status, 401);
  const headers = { Authorization: "Bearer " + key };
  const client = new Client({ name: "factory-floor-test", version: "1" });
  const transport = new StreamableHTTPClientTransport(url, {
    requestInit: { headers },
    fetch: (input, init) => call(new Request(input, init)),
  });
  t.after(async () => {
    await client.close();
    await rm(dir, { recursive: true, force: true });
  });
  await client.connect(transport);
  assert.equal((await client.listTools()).tools.length, 8);
  const run = async (name: string, args: Record<string, unknown> = {}) => {
    const result = await client.callTool({ name, arguments: args });
    const text = (result.content as { text: string }[])[0].text;
    assert.ok(!result.isError, text);
    return JSON.parse(text);
  };
  assert.equal(
    presence(agent, await snapshot(team, f.id, [channel])),
    undefined,
  );
  assert.equal((await run("join_factory")).profile, "board-helper");
  assert.equal(
    presence(agent, await snapshot(team, f.id, [channel]))?.state,
    "connected",
  );
  const { task } = await team.tasks.create(channel, "Check submission");
  const { task: other } = await team.tasks.create(
    "factory/review/private",
    "Private",
  );
  assert.equal((await run("list_tasks")).tasks.length, 1);
  assert.ok(
    (await client.callTool({ name: "claim_task", arguments: { id: other.id } }))
      .isError,
  );
  const { id, epoch } = await run("claim_task", { id: task.id });
  await run("renew_task", { id, epoch });
  await run("reply", { id, epoch, text: "Working" });
  assert.ok(
    (
      await client.callTool({
        name: "complete_task",
        arguments: { id, epoch: epoch + 1, result: "Stale" },
      })
    ).isError,
  );
  const { created } = await run("complete_task", {
    id,
    epoch,
    result: "Verified",
  });
  assert.equal((await team.thread(id)).message.task?.state, "completed");
  const output = (await team.thread(created[0])).message;
  assert.equal(output.channel, "factory/review/out");
  assert.equal(output.task?.state, "ready");
  assert.deepEqual(output.task?.needs, [id]);
  await keyAction("issue");
  assert.equal(
    (await call(new Request(url, { method: "POST", headers }))).status,
    401,
  );
  await save(team, remove(saved, agent.id));
  assert.deepEqual(await keyAction("status"), { configured: false });
});

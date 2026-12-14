import { simpleCommand, propose } from "../src/lib/command";
import { test } from "node:test";
import assert from "node:assert/strict";
import { board } from "@vercel/board";
import { local } from "@vercel/board/backend-local";
import {
  managedElsewhere,
  mergeMessage,
  configPath,
  Conflict,
  factories,
  save,
  snapshot,
} from "../src/lib/board";
import { content } from "../src/lib/content";
import { connect, remove, factorySchema, toolUrl } from "../src/lib/factory";
import { stateNow, summarize } from "../src/lib/live";

test("Content factory has valid directions and no dangling wires after deletion", () => {
  const f = factorySchema.parse(content());
  assert.equal(f.edges.length, 13);
  assert.equal(f.edges.filter((e) => e.kind === "pings me").length, 1);
  assert.equal(connect(f, "ideas", "approved"), f);
  assert.equal(remove(f, "ideas").edges.length, 10);

  assert.ok(!toolUrl.safeParse("https://user:pass@example.com").success);
});
test("Board revisions survive mentions, conflicts and oversized drawings", async () => {
  const b = board({ backend: local({ memory: true }) });
  const f = content();
  f.name = "Content @test";
  const first = await save(b, f);
  assert.deepEqual(await factories(b), [first]);
  await assert.rejects(() => save(b, f), Conflict);
  first.nodes.push({
    id: "stroke",
    type: "doodle",
    x: 0,
    y: 0,
    points: Array.from({ length: 3000 }, (_, i) => [i, i]),
  });
  const second = await save(b, first);
  assert.deepEqual(await factories(b), [second]);
  assert.equal(
    (await b.threads({ channel: configPath(f.id) })).threads.length,
    2,
  );
});
test("Board tasks, pings, claims, results and MCP heartbeats reach the live view", async () => {
  const b = board({ backend: local({ memory: true }) });
  const { task } = await b.tasks.create("factory/content/ideas", "An idea");
  await b.post("factory/content/people/agustin", "Please review");
  const agent = b.as("idea-agent");
  await agent.post(
    "factory/content/presence",
    JSON.stringify({ state: "watching", tools: { monid: "error" } }),
  );
  const read = () =>
    snapshot(b, "content", [
      "factory/content/ideas",
      "factory/content/people/agustin",
    ]);
  const s = await read();
  assert.equal(s.tasks.length, 2);
  assert.equal(s.agents["idea-agent"].tools.monid, "error");
  assert.equal(summarize(content(), s).bottleneck, "ideas");
  const claim = await b.tasks.claim(task.id);
  assert.equal((await read()).tasks[0].state, "claimed");
  await claim.complete("Ok");
  const completed = (await read()).tasks[0];
  assert.equal(completed.result, "Ok");
  assert.ok(completed.completedAt);
});

test("Watch previews are reversible and reuse an existing inbox", () => {
  const f = content();
  const command = simpleCommand(
    "Add a Codex agent that watches footage and pings me",
    ["factory/content/footage", "factory/content/people/agustin"],
  );
  assert.ok(command);
  const preview = propose(f, command);
  assert.equal(preview.nodes.length, f.nodes.length + 1);
  assert.deepEqual(
    preview.edges.slice(-2).map((e) => e.kind),
    ["watches", "pings me"],
  );
  assert.equal(preview.edges.at(-1)?.target, "inbox");
  assert.deepEqual(f, content());
  assert.ok(factorySchema.safeParse(preview).success);
});
test("An old revision with a new reply never becomes the current config", async () => {
  const b = board({ backend: local({ memory: true }) });
  const one = await save(b, content());
  const older = (await b.threads({ channel: configPath(one.id) })).threads[0]
    .message;
  const two = await save(b, { ...one, name: "Edited" });
  await b.reply(older.id, "Old thread");
  assert.deepEqual(await factories(b), [two]);
});

test("Live events keep the highest version, including deletes and expired leases", async () => {
  const b = board({ backend: local({ memory: true }) });
  const path = "factory/content/scripts";
  const { task } = await b.tasks.create(path, "A script");
  const data = await snapshot(b, "content", [path]);
  const versions = new Map([[task.id, task.version]]);
  const merge = (m: typeof task) =>
    mergeMessage(data, "content", [path], versions, m);
  const claim = await b.tasks.claim(task.id);
  const held = (await b.thread(task.id)).message;
  assert.ok(merge(held));
  assert.equal(merge(task), false);
  assert.equal(data.tasks[0].state, "claimed");
  assert.equal(
    stateNow(data.tasks[0], Date.parse(held.task!.claim!.until)),
    "ready",
  );
  await claim.complete("done");
  const done = (await b.thread(task.id)).message;
  merge(done);
  assert.equal(data.tasks[0].result, "done");
  merge({ ...done, deleted: true, version: done.version + 1 });
  assert.equal(merge(done), false);
  assert.equal(data.tasks.length, 0);
});

test("Retired quality rules load without carrying over to the active drawing", () => {
  const f = content();
  const config = factorySchema.parse({
    ...f,
    nodes: f.nodes.map((n) => ({ ...n, checks: ["legacy"] })),
  });
  assert.ok(config.nodes.every((n) => !("checks" in n)));
});

test("Shared drawings separate approval rights by project environment", () => {
  const owner = "vercel:project:demo:preview";
  assert.equal(
    managedElsewhere(owner, "demo", "production"),
    "the preview editor",
  );
  assert.equal(managedElsewhere(owner, "demo", "preview"), undefined);
  const { queues } = summarize(content(), {
    agents: {},
    avatars: {},
    now: Date.now(),
    tasks: [
      {
        id: "idea",
        path: "factory/content/ideas",
        text: "Review",
        state: "blocked",
        kind: "awaiting_approval",
        createdAt: new Date().toISOString(),
        managedBy: "the preview editor",
      },
    ],
  });
  assert.equal(queues.get("ideas")?.waitingForYou, 0);
  assert.equal(queues.get("ideas")?.counts.blocked, 1);
});

test("canvas video metadata survives snapshots and live Board claims without leaking file URLs", async () => {
  const b = board({ backend: local({ memory: true }) });
  const path = "factory/content/videos-for-review";
  const attachment = await b.upload({
    name: "factory-cut.mp4",
    type: "video/mp4",
    data: new Uint8Array([1, 2, 3]),
  });
  const { task } = await b.tasks.create(path, {
    text: "Cut",
    attachments: [attachment],
  });
  const data = await snapshot(b, "editing", [path]);
  const file = {
    id: attachment.id,
    name: "factory-cut.mp4",
    type: "video/mp4",
  };
  assert.deepEqual(data.tasks[0].video, file);
  const held = await b.tasks.claim(task.id);
  mergeMessage(data, "editing", [path], new Map(), held.task);
  assert.deepEqual(data.tasks[0].video, file);
  await held.release();
});

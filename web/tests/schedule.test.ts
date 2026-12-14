import test from "node:test";
import assert from "node:assert/strict";
import { board } from "@vercel/board";
import { local } from "@vercel/board/backend-local";
import { content } from "../src/lib/content";
import { type Agent, factorySchema } from "../src/lib/factory";
import { nextRun, dueInput, eligibleInput } from "../src/lib/schedule";
import { scheduledTask } from "../src/lib/scheduled-task";
import { placeAgent } from "../src/lib/reuse";

const slot = Date.parse("2026-12-14T17:00:00Z");
const timezone = "America/Los_Angeles";
function setup() {
  const f = content();
  const a = f.nodes.find((n): n is Agent => n.id === "idea-agent")!;
  a.operation = "script";
  a.schedule = {
    cron: "0 9 * * 1-5",
    timezone,
    enabled: true,
    task: "Write the Monday video",
  };
  return { f, a };
}
test("local weekday cron follows daylight savings and rejects invalid times", () => {
  assert.equal(
    nextRun(
      "0 9 * * 1-5",
      timezone,
      new Date("2026-07-03T18:00Z"),
    )?.toISOString(),
    "2026-07-06T16:00:00.000Z",
  );
  for (const bad of ["* * * * * *", "61 * * * *", "0 0 31 2 *", "invalid"])
    assert.equal(nextRun(bad, timezone), null);
  assert.equal(nextRun("* * * * *", "nope"), null);
});
test("only an exact enabled slot can create a task, copies start paused", () => {
  const { f, a } = setup();
  assert.equal(dueInput(f, a, slot)?.id, "research");
  assert.equal(dueInput(f, a, slot + 60000), undefined);
  const copy = placeAgent(f, a, "copy", 1, 2).nodes.at(-1) as Agent;
  assert.equal(copy.schedule?.enabled, false);
  assert.ok(
    factorySchema
      .parse(f)
      .nodes.some((n) => n.type === "agent" && n.schedule?.enabled),
  );
  a.schedule!.enabled = false;
  assert.equal(dueInput(f, a, slot), undefined);
});
test("filtered, reviewed and external workers do not auto-run", () => {
  const { f, a } = setup();
  const edge = f.edges.find((e) => e.target === a.id)!;
  edge.filter = "type=foo";
  assert.equal(eligibleInput(f, a), undefined);
  delete edge.filter;
  assert.equal(eligibleInput(f, { ...a, kind: "grok" }), undefined);
  assert.equal(eligibleInput(f, { ...a, operation: "monitor" }), undefined);
  edge.source = "ideas";
  assert.equal(eligibleInput(f, a), undefined);
});
test("Board deduplicates a scheduled slot and targets the selected worker", async () => {
  const b = board({ backend: local({ memory: true }) });
  const { f, a } = setup();
  const first = await scheduledTask(b, f, a, slot);
  assert.ok(first);
  assert.equal(await scheduledTask(b, f, a, slot), first);
  const { message } = await b.thread(first);
  assert.equal(message.text, a.schedule?.task);
  assert.equal(message.labels["factory.worker"], a.id);
  assert.equal(message.task?.state, "ready");
  assert.notEqual(await scheduledTask(b, f, a, slot + 86400000), first);
});

test("source agents can run from their instructions without an incoming wire", async () => {
  const { f, a } = setup();
  a.operation = "ideas";
  a.tools = [];
  f.edges = f.edges.filter((e) => e.target !== a.id);
  const b = board({ backend: local({ memory: true }) });
  const id = await scheduledTask(b, f, a, slot);
  assert.ok(id);
  const { message } = await b.thread(id);
  assert.equal(message.channel, "factory/content/scheduled-runs");
  assert.equal(message.labels["factory.worker"], a.id);
});

test("Play once targets the saved agent while paused without changing its next timer", async () => {
  const { f, a } = setup();
  f.edges = f.edges.filter((e) => e.target !== a.id);
  a.schedule!.enabled = false;
  const original = structuredClone(a);
  const b = board({ backend: local({ memory: true }) });
  const play = { requestId: crypto.randomUUID(), beforeCreate: async () => {} };
  assert.equal(await scheduledTask(b, f, a, slot), undefined);
  const first = await scheduledTask(b, f, a, play);
  assert.ok(first);
  assert.equal(await scheduledTask(b, f, a, play), first);
  const { message } = await b.thread(first);
  assert.equal(message.labels["factory.worker"], a.id);
  assert.equal(message.text, a.schedule!.task);
  assert.equal(message.channel, "factory/content/scheduled-runs");
  assert.deepEqual(a, original);
  const second = await scheduledTask(b, f, a, {
    ...play,
    requestId: crypto.randomUUID(),
  });
  assert.ok(second);
  assert.notEqual(first, second);
  const { delivery } = await import("../src/lib/control");
  const wake = delivery.parse({
    run: crypto.randomUUID(),
    factory: f.id,
    agent: a.id,
    taskId: second,
  });
  assert.equal(wake.taskId, second);
  await assert.rejects(
    scheduledTask(b, f, a, {
      requestId: crypto.randomUUID(),
      beforeCreate: async () => {
        throw Error("disabled");
      },
    }),
    /disabled/,
  );
  assert.equal(
    (await b.tasks.list({ channel: message.channel })).tasks.length,
    2,
  );
  delete a.schedule;
  assert.equal(await scheduledTask(b, f, a, play), undefined);
});

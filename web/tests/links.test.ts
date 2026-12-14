import test from "node:test";
import assert from "node:assert/strict";
import { board } from "@vercel/board";
import { local } from "@vercel/board/backend-local";
import { content } from "../src/lib/content";
import { latest, save } from "../src/lib/board";
import {
  connect,
  emptyFactory,
  makeAgent,
  factorySchema,
} from "../src/lib/factory";
import {
  addInput,
  sharedChannels,
  direction,
  overviewHealth,
} from "../src/lib/links";
import { blank } from "../src/lib/live";
import { layout } from "../src/components/overview/layout";
import { channels, approve, settle } from "../src/lib/pipeline";
import { routes } from "../src/lib/personal";

const path = "factory/content/approved";
const idea = addInput(emptyFactory("content"), path);
idea.nodes.push(makeAgent("human", "Agustin", "person", 0, 0));
const source = connect(idea, "human", idea.nodes[0].id);
const target = addInput(emptyFactory("editing"), path);
target.nodes.push(makeAgent("script-droid", "script-droid", "droid", 20, 30));
const editing = addInput(target, path, "script-droid");

test("Membership is by full path. Only writers and watchers produce direction", () => {
  const other = addInput(emptyFactory("other"), "factory/other/approved");
  const pending = sharedChannels([source, target, other]).get(path)!;
  assert.equal(pending.length, 2);
  assert.equal(direction(pending[0], pending), "shared");
  const linked = sharedChannels([source, editing]).get(path)!;
  assert.equal(direction(linked[0], linked), "out");
  assert.equal(direction(linked[1], linked), "in");
  assert.equal(addInput(editing, path, "script-droid"), editing);
  assert.ok(factorySchema.safeParse(editing).success);
});

test("Approval hands off to the other drawing by Board path with the original dependency", async () => {
  const b = board({ backend: local({ memory: true }) });
  const ideas = "factory/content/ideas";
  await save(b, addInput(source, ideas, "human"));
  const saved = await save(b, editing);
  const origin = (await latest(b, "content"))!;
  const destination = (await latest(b, "editing"))!;
  const worker = destination.nodes.find((n) => n.type === "agent")!;
  const input = channels(destination, worker, true)[0];
  assert.equal(input.path, path);
  // The local Board uses a distinct principal per profile.
  const {
    task: { id },
  } = await b.as("agustin").tasks.create(ideas, {
    text: "Review this idea",
  });
  await b
    .as("agustin")
    .tasks.block(id, "Approve?", { kind: "awaiting_approval" });
  await approve(b, origin, (await b.thread(id)).message);
  const { threads } = await b.threads({ channel: input.path });
  assert.equal(threads.length, 1);
  assert.deepEqual(threads[0].message.task?.needs, [id]);
  assert.equal(threads[0].message.task?.state, "ready");
  await save(b, { ...saved, edges: [] });
  assert.deepEqual(channels((await latest(b, "editing"))!, worker, true), []);
});

test("Oldest outstanding work wins across drawings even with a deeper queue elsewhere", () => {
  const task = {
    text: "",
    state: "ready",
    path: "factory/content/ideas",
    createdAt: new Date(5000).toISOString(),
  };
  const health = overviewHealth([content(), editing], {
    ...blank,
    now: 10000,
    tasks: [
      { ...task, id: "1" },
      { ...task, id: "2" },
      {
        ...task,
        id: "3",
        path,
        createdAt: new Date(1000).toISOString(),
        state: "blocked",
      },
    ],
  });
  assert.equal(health.worst, path);
  assert.equal(health.queues.get(path)?.count, 1);
  assert.equal(overviewHealth([content()], blank).worst, undefined);
});

test("The shared queue sits between blocks regardless of switcher order", () => {
  for (const list of [
    [editing, source],
    [target, source],
    [source, editing],
  ]) {
    const positions = layout(list, sharedChannels(list));
    assert.ok(positions.get("content")!.x < positions.get(path)!.x);
    assert.ok(positions.get(path)!.x < positions.get("editing")!.x);
  }
});

test("Repeated queue placements share one path, door and delivery per agent", async () => {
  const b = board({ backend: local({ memory: true }) });
  const first = source.nodes[0];
  assert.equal(first.type, "channel");
  const alias = { ...first, id: "second", x: first.x + 200 };
  const placed = { ...source, nodes: [...source.nodes, alias] };
  assert.equal(connect(placed, "human", alias.id), placed);
  const duplicate = { ...source.edges[0], id: "again", target: alias.id };
  assert.equal(
    factorySchema.safeParse({
      ...placed,
      edges: [...placed.edges, duplicate],
    }).success,
    false,
  );
  const watcher = makeAgent("bot", "Bot", "grok", 50, 50);
  const wired = connect(
    { ...placed, nodes: [...placed.nodes, watcher] },
    alias.id,
    watcher.id,
  );
  assert.equal(connect(wired, first.id, watcher.id), wired);
  assert.ok(factorySchema.safeParse(wired).success);
  await save(b, wired);
  const restored = (await latest(b, wired.id))!;
  assert.equal(sharedChannels([restored]).size, 0);
  const peers = sharedChannels([restored, editing]).get(path)!;
  assert.equal(peers.length, 2);
  assert.ok(peers[0].writes && peers[0].watches);
  assert.equal(direction(peers[0], peers), "out");
  assert.equal(channels(restored, watcher, true)[0].id, alias.id);
  assert.deepEqual(
    routes(restored, watcher, true).map((r) => r.path),
    [path],
  );
  const human = restored.nodes.find((n) => n.type === "agent")!;
  assert.equal(channels(restored, human, false).length, 1);
  const { task } = await b.tasks.create("factory/content/ideas", "Review");
  const claim = await b.tasks.claim(task.id);
  await settle(b, restored, human, claim, ["Approved"]);
  assert.equal((await b.threads({ channel: path })).threads.length, 1);
});

test("A person can approve an unassigned ready idea posted by another Board profile", async () => {
  const b = board({ backend: local({ memory: true }) });
  const f = addInput(source, "factory/content/ideas", "human");
  const { task } = await b
    .as("idea-generation")
    .tasks.create("factory/content/ideas", {
      text: "Review this external idea",
    });
  const m = (await b.thread(task.id)).message;
  await approve(b, f, m);
  assert.equal((await b.thread(task.id)).message.task?.state, "completed");
  const { threads } = await b.threads({ channel: path });
  assert.equal(threads.length, 1);
  assert.deepEqual(threads[0].message.task?.needs, [task.id]);
  assert.equal(threads[0].message.task?.state, "ready");
  await assert.rejects(approve(b, f, (await b.thread(task.id)).message));
});

import test from "node:test";
import assert from "node:assert/strict";
import { board } from "@vercel/board";
import { local } from "@vercel/board/backend-local";
import { content } from "../src/lib/content";
import { type Agent, toolUrl } from "../src/lib/factory";
import {
  accepts,
  intake,
  channels,
  settle,
  scoped,
  matches,
} from "../src/lib/pipeline";
import { runInSandbox } from "../agents/sandbox";
import { presence, blank } from "../src/lib/live";

const f = content();
const station = (id: string) =>
  f.nodes.find((n): n is Agent => n.type === "agent" && n.id === id)!;
test("Live analytics sources are configured and Grok is self-managed", () => {
  const bot = station("grok-bot");
  assert.equal(bot.name, "Cheif of staff");
  assert.equal(bot.tools.length, 0);
  assert.equal(bot.operation, undefined);
  assert.equal(
    channels(f, bot, true)[0].path,
    "factory/content/people/agustin",
  );
  assert.deepEqual(
    f.nodes.flatMap((n) =>
      n.type === "agent" ? n.tools.map((t) => t.url) : [],
    ),
    ["https://mcp.zernio.com/mcp", "https://api.monid.ai/v1/run"],
  );
  assert.equal(toolUrl.safeParse("/mcp/anything-else").success, false);
  const s = {
    ...blank,
    now: 200000,
    agents: { [bot.name]: { state: "watching" as const, tools: {} } },
  };
  assert.equal(presence(bot, s), undefined);
  const posts = { [bot.profile!]: s.now };
  assert.equal(presence(bot, { ...s, posts })?.state, "connected");
  assert.equal(presence(bot, { ...s, posts, now: s.now + 91000 })?.at, s.now);
});
test("A script hands off to the edited queue with a Board dependency", async () => {
  const b = board({ backend: local({ memory: true }) });
  const agent = station("edit-droid");
  assert.equal(agent.kind, "droid");
  assert.deepEqual(agent.tools, []);
  const input = channels(f, agent, true)[0].path;
  const edited = {
    ...f,
    nodes: f.nodes.map((n) =>
      n.id === "videos" ? { ...n, path: "factory/content/drafts" } : n,
    ),
  };
  const { task } = await b.tasks.create(input, {
    text: "script",
    labels: { format: "short" },
  });
  assert.ok(matches("format=short", task));
  assert.ok(!matches("format=long", task));
  const claim = await b.tasks.claim(task.id);
  const [id] = await settle(
    b,
    edited,
    { ...agent, operation: "write" },
    claim,
    ["output"],
  );
  const { message } = await b.thread(id);
  assert.deepEqual(message.task?.needs, [task.id]);
  assert.equal(message.channel, "factory/content/drafts");
  assert.equal(message.task?.state, "ready");
  assert.equal((await b.thread(task.id)).message.task?.state, "completed");
});
test("A stopped sandbox aborts before handing off", async () => {
  const agent = station("edit-droid");
  const ac = new AbortController();
  const steps: string[] = [];
  await assert.rejects(
    runInSandbox(
      agent,
      { id: "script", text: "test script" },
      ac.signal,
      (run) => {
        steps.push(run.step);
        ac.abort();
      },
    ),
    /abort/i,
  );
  assert.equal(steps.length, 2);
  assert.equal(steps.at(-1), "Stopped");
  await assert.rejects(
    runInSandbox(
      { ...agent, sandbox: undefined },
      { id: "script", text: "test script" },
      ac.signal,
      () => {},
    ),
    /Enable/,
  );
});
test("Worker writes stay inside Content task channels", () => {
  for (const path of [
    "factory/other/ideas",
    "factory/content/config",
    "factory/content/presence",
    "people/agustin",
    "factory/content/../general",
    "general",
  ])
    assert.throws(() => scoped(path));
});

test("Directed snapshots cannot be consumed by another writer on research", async () => {
  const b = board({ backend: local({ memory: true }) });
  const idea = station("idea-agent"),
    other = station("script-droid"),
    monitor = station("watcher");
  const path = channels(f, idea, true)[0].path;
  const id = await intake(b, f, path, "snapshot", "run-once", idea.id);
  const { message } = await b.thread(id);
  assert.ok(accepts(idea, message));
  assert.ok(accepts(monitor, message));
  assert.ok(!accepts(other, message));
  const manual = await intake(b, f, path, "manual task", "new-task");
  assert.ok(accepts(other, (await b.thread(manual)).message));
});

test("an undeliverable render stays on the original task without becoming input footage", async () => {
  const b = board({ backend: local({ memory: true }) });
  const agent = station("edit-droid");
  const { task } = await b.tasks.create(
    "factory/content/footage",
    "Create a short",
  );
  const claim = await b.tasks.claim(task.id);
  const disconnected = {
    ...f,
    edges: f.edges.filter((e) => e.source !== agent.id),
  };
  await assert.rejects(
    settle(b, disconnected, agent, claim, ["Result"], Buffer.from("video")),
    /saved in the task thread/,
  );
  const { replies } = await b.thread(task.id);
  const { isRenderReply } = await import("../src/lib/recording");
  assert.equal(isRenderReply(replies[0]), true);
  assert.equal(
    await (await b.download(replies[0].attachments[0].id)).text(),
    "video",
  );
  await claim.release();
});

test("retry delivery uses only the MP4 saved on the selected task", async () => {
  const { savedRender } = await import("../agents/footage");
  const b = board({ backend: local({ memory: true }) });
  const path = "factory/content/footage";
  const { task } = await b.tasks.create(path, "Edit");
  const second = await b.tasks.create(path, "Other");
  const video = Buffer.from("0000ftypmp42");
  const file = await b.upload({
    name: "factory-cut.mp4",
    type: "video/mp4",
    data: video,
  });
  await b.reply(task.id, {
    text: "Video rendered. Delivery failed.",
    attachments: [file],
  });
  const signal = new AbortController().signal;
  assert.deepEqual(await savedRender(task.id, file.id, signal, b), video);
  await assert.rejects(
    savedRender(second.task.id, file.id, signal, b),
    /unavailable/,
  );
});

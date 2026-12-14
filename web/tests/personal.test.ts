import test from "node:test";
import assert from "node:assert/strict";
import { board } from "@vercel/board";
import { local } from "@vercel/board/backend-local";
import { content } from "../src/lib/content";
import {
  connect,
  makeAgent,
  personalKinds,
  types,
  type Agent,
} from "../src/lib/factory";
import {
  instructions,
  avatarRequest,
  profileAvatar,
} from "../src/lib/personal";
import { blank, presence } from "../src/lib/live";
import { seenEvent } from "../src/lib/seen";

test("All personal kinds use Board commands and never run inside the factory", async () => {
  const { workers } = await import("../src/lib/control");
  const f = content();
  for (const kind of personalKinds) {
    const a = makeAgent(kind, types[kind].label, kind, 50, 90);
    f.nodes.push(a);
    const wired = connect(
      connect(connect(f, "ideas", a.id), "footage", a.id),
      a.id,
      "approved",
    );
    const block = instructions(
      wired,
      { ...a, access: "cli" },
      "https://factory.example",
    );
    assert.match(block, /npx skills add vercel\/board --skill board/);
    if (kind === "grok") {
      assert.match(block, /BOARD_AVATAR/);
      assert.doesNotMatch(block, /logos\/grok/);
    } else
      assert.ok(
        block.includes(
          "--avatar 'https://factory.example/logos/" + types[kind].logo + "'",
        ),
      );
    assert.match(block, /vb tail factory\/content\/ideas --json/);
    assert.match(block, /vb tail factory\/content\/footage --json/);
    assert.ok(
      block.includes(
        'vb tasks create factory/content/approved "$RESULT" --needs "$ID" --no-sync',
      ),
    );
    assert.equal(a.model, "");
    assert.ok(!workers(wired).some((w) => w.id === a.id));
  }
  const chief = f.nodes.find(
    (n): n is Agent => n.id === "grok-bot" && n.type === "agent",
  )!;
  assert.ok(
    instructions(f, chief, "https://factory.example").includes(
      "--as 'chief-of-staff'",
    ),
  );
  assert.equal(chief.name, "Cheif of staff");
  assert.deepEqual(
    workers(f).map((n) => n.kind),
    ["eve", "droid", "droid", "builtin"],
  );
});
test("Board actor events, posts and claims identify the actor and preserve the newest timestamp", async () => {
  const b = board({ backend: local({ memory: true }) });
  const { task } = await b.tasks.create(
    "factory/qa/jobs",
    "Check profile attribution",
  );
  const a = makeAgent("qa", "Codex", "codex", 0, 0);
  const agent = b.as("codex");
  await agent.tasks.claim(task.id);
  await agent.reply(task.id, "Claimed");
  const { events } = await b.poll({ last: 100, all: true });
  const state = { ...blank };
  const bare = events.find((e) => e.type === "actor.seen")!;
  assert.equal(seenEvent(state, bare), false);
  assert.equal(presence({ ...a, profile: "client" }, state), undefined);
  assert.equal(presence(a, state), undefined);
  for (const type of ["actor.seen", "task.claimed", "message.posted"]) {
    const event = [...events].reverse().find((e) => e.type === type)!;
    const data = { ...blank };
    seenEvent(data, event);
    assert.equal(presence(a, data)?.at, Date.parse(event.createdAt));
    seenEvent(state, event);
  }
  for (const ev of events.reverse()) seenEvent(state, ev);
  assert.equal(presence(a, state)?.at, Date.parse(events[0].createdAt));
  assert.equal(presence({ ...a, profile: "someone/codex" }, state), undefined);
});

test("Grok setup uses the existing profile and publishes only on demand", () => {
  const f = content();
  const agent = {
    ...makeAgent("on-demand", "Grok Bot", "grok", 10, 20),
    profile: "s4m3r/chief-of-staff",
  };
  f.nodes.push(agent);
  const setup = instructions(f, agent, "https://factory.example");
  assert.match(setup, /--as 'chief-of-staff'/);
  assert.match(setup, /vb whoami/);
  assert.doesNotMatch(
    setup,
    /vb tasks create|vb post|watch|follow|tail |claim/i,
  );
  const wired = connect(f, agent.id, "ideas");
  const block = instructions(wired, agent, "https://factory.example");
  assert.ok(
    block.includes(
      'vb tasks create factory/content/ideas "$TASK" --idempotency-key "$REQUEST_ID" --no-sync',
    ),
  );
  assert.doesNotMatch(
    block,
    /vb post|watch|follow|vb tail|claim|--needs|join_factory/i,
  );
  assert.match(
    instructions(wired, { ...agent, access: "mcp" }, "https://factory.example"),
    /requires an input task/,
  );
});

test("Grok can announce a picture without a watched queue, and qualified avatars do not collide", async () => {
  const f = content();
  const a = makeAgent("custom", "Idea Generation", "grok", 0, 0);
  const request = avatarRequest(f, a);
  assert.match(
    request,
    /--as 'idea-generation' --avatar "\$BOARD_AVATAR" post factory\/content\/agents/,
  );
  assert.doesNotMatch(request, /tasks create/);
  const url = "https://images.example/avatar.png";
  const { updateAvatar } = await import("../src/lib/board");
  const live: Record<string, string> = {};
  const profile = {
    handle: "s4m3r/idea-generation",
    name: "Idea Generation",
    avatar: url,
  };
  updateAvatar(live, profile);
  assert.equal(profileAvatar(a, live), url);
  updateAvatar(live, { ...profile, avatar: null });
  assert.equal(profileAvatar(a, live), undefined);
  const avatars = {
    "one/idea-generation": url,
    "two/idea-generation": "https://example.com/another.png",
  };
  assert.equal(profileAvatar(a, avatars), undefined);
  assert.equal(
    profileAvatar({ ...a, profile: "one/idea-generation" }, avatars),
    url,
  );
  assert.match(
    instructions(f, { ...a, picture: url }, "https://factory.example"),
    /--avatar 'https:\/\/images.example\/avatar.png'/,
  );
});

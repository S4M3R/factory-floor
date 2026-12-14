import test from "node:test";
import assert from "node:assert/strict";
import { content } from "../src/lib/content";
import {
  connect,
  emptyFactory,
  factorySchema,
  makeAgent,
  remove,
  type Agent,
} from "../src/lib/factory";
import { blank, presence } from "../src/lib/live";
import { boardName, routes } from "../src/lib/personal";
import { canShareProfile, placeAgent, reusableAgents } from "../src/lib/reuse";

test("Grok can share a profile across drawings while each placement watches its own queue", () => {
  const f = content();
  const original = f.nodes.find(
    (n): n is Agent => n.type === "agent" && n.kind === "grok",
  )!;
  const added = placeAgent(f, original, "second", 130, 75);
  const wired = factorySchema.parse(connect(added, "ideas", "second"));
  const second = wired.nodes.at(-1) as Agent;
  assert.equal(second.picture, original.picture);
  assert.equal(second.profile, "s4m3r/chief-of-staff");
  assert.ok(canShareProfile(original, second));
  assert.equal(routes(wired, second, true)[0].path, "factory/content/ideas");
  assert.deepEqual(routes(wired, original, true), routes(f, original, true));
  const snapshot = { ...blank, posts: { "s4m3r/chief-of-staff": 123 } };
  assert.equal(presence(second, snapshot)?.state, "connected");
  const other = placeAgent(
    emptyFactory("Second drawing"),
    second,
    "third",
    0,
    0,
  );
  assert.equal(
    reusableAgents([wired, other]).filter(({ agent }) => agent.kind === "grok")
      .length,
    1,
  );
  assert.deepEqual(remove(wired, "second"), f);
});

test("reuse pins implicit personal handles, leaves tool settings independent and skips old wires", () => {
  const agent = makeAgent("bot", "My bot", "grok", 0, 0);
  const placed = placeAgent(emptyFactory("Another"), agent, "alias", 1, 2);
  const node = placed.nodes[0] as Agent;
  node.name = "New display name";
  assert.equal(boardName(node), "my-bot");
  const source = makeAgent("droid", "Writer", "droid", 0, 0, "gpt-6.3-astra", [
    "monid",
  ]);
  const copy = placeAgent(placed, source, "copy", 3, 4);
  (copy.nodes[1] as Agent).tools.pop();
  assert.equal(source.tools.length, 1);
  assert.equal(copy.edges.length, 0);
});

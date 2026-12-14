import { test } from "node:test";
import assert from "node:assert/strict";
import { content } from "../src/lib/content";
import { defaultModel, makeAgent } from "../src/lib/factory";
import { modelOptions, modelForKind } from "../src/lib/models";

test("only the seeded video Droid defaults to GPT-6.3 Astra", () => {
  const agents = content().nodes.filter((n) => n.type === "agent");
  assert.equal(
    agents.find((a) => a.id === "edit-droid")?.model,
    "gpt-6.3-astra",
  );
  assert.equal(
    agents.find((a) => a.id === "script-droid")?.model,
    defaultModel("droid"),
  );
  for (const agent of agents.filter((a) => ["droid", "eve"].includes(a.kind))) {
    assert.ok(modelOptions(agent.kind).some(({ id }) => id === agent.model));
  }
});

test("changing runtimes maps shared models to their provider IDs", () => {
  const agent = makeAgent("a", "editor", "droid", 0, 0, "gpt-6.3-astra");
  assert.equal(modelForKind(agent, "eve"), "openai/gpt-6.3-astra");
  assert.equal(
    modelForKind(
      { ...agent, kind: "eve", model: "openai/gpt-6.3-astra" },
      "droid",
    ),
    "gpt-6.3-astra",
  );
  assert.equal(
    modelForKind({ ...agent, kind: "person", model: "" }, "droid"),
    defaultModel("droid"),
  );
  assert.equal(modelForKind(agent, "person"), "");
});

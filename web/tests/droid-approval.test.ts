import assert from "node:assert/strict";
import test from "node:test";
import { droidContext, readHandoff } from "../agents/sandbox";
import { droidHandoff, droidOutputs, requireArtifact } from "../agents/work";
import { makeAgent } from "../src/lib/factory";
import { recordingText } from "../src/lib/recording";

const droid = makeAgent("research", "Research", "droid", 0, 0);
droid.instructions =
  "When approved, research this idea and hand off your findings.";
const source = {
  channel: "factory/content/approved",
  text: "# A Real Day Building a Voice AI Startup in SF\n\n**Hook** — Nobody posts the boring part.",
};

test("Only the approved Board queue supplies approval to a Droid", () => {
  const context = droidContext(droid, source.channel);
  assert.ok(context.instructions.startsWith(droid.instructions));
  assert.match(context.instructions, /approval condition is satisfied/);
  assert.ok(context.schema);
  for (const path of [
    "factory/content/ideas",
    "factory/other/approved",
    undefined,
  ]) {
    assert.deepEqual(droidContext(droid, path), {
      instructions: droid.instructions,
      schema: undefined,
    });
  }
});

test("A refused or incomplete research task cannot become a recording ticket", () => {
  const refusal =
    "**Status: no research done and no handoff sent. The item is not marked as approved.**\n\n**Item:** A Real Day";
  assert.throws(() => requireArtifact(refusal), /Missing deliverable/);
  assert.throws(
    () => droidHandoff(droid, source, refusal),
    /Missing deliverable/,
  );
  assert.throws(
    () => readHandoff({ status: "blocked", content: "Need a research tool" }),
    /Need a research tool/,
  );
  assert.throws(
    () => readHandoff({ status: "delivered", content: " " }),
    /no deliverable/,
  );
  assert.throws(() => readHandoff({ status: "skip", content: "No output" }));
  assert.doesNotThrow(() => requireArtifact("# I can't believe this worked"));
});

test("Approvals keep their idea title and hook through research, scripting and recording", () => {
  const findings = readHandoff({
    status: "delivered",
    content: "## Findings\nUse timestamp captions.",
  });
  const handoff = droidHandoff(droid, source, findings);
  assert.match(handoff, /## Approved brief/);
  assert.ok(handoff.includes("**Hook** — Nobody posts the boring part."));
  assert.ok(handoff.endsWith(findings));
  const script = { ...droid, operation: "script" as const };
  assert.ok(droidContext(script, "factory/content/editing-handoff").schema);
  const scriptText = droidHandoff(
    script,
    { channel: "factory/content/editing-handoff", text: handoff },
    "## Script\nUse a desk shot.",
  );
  const recording = recordingText(handoff, scriptText);
  assert.equal(
    recording.split("\n")[0],
    "Record: A Real Day Building a Voice AI Startup in SF",
  );
  assert.ok(recording.includes("## Script"));
});

test("V11 edit plans only select available B-roll", async () => {
  const { reelSchema } = await import("../agents/reel");
  const shot = { clip: "Team", start: 3, end: 5, reason: "working together" };
  const plan = {
    intent: "A day in SF",
    musicMood: "warm",
    hook: "What changed?",
    close: "Try it?",
    signals: [],
    shots: [shot],
    corrections: [],
  };
  assert.ok(reelSchema.safeParse(plan).success);
  assert.ok(
    !reelSchema.safeParse({ ...plan, shots: [{ ...shot, clip: "../speaker" }] })
      .success,
  );
});

test("Only opt-in scheduled scouts can search and empty runs have no approval task", () => {
  const channel = "factory/content/scheduled-runs";
  const scout = {
    ...droid,
    webResearch: true,
    instructions: "Use WebSearch for recent model launches.",
  };
  assert.equal(droidContext(scout, channel).webSearch, true);
  assert.equal(droidContext(droid, channel).webSearch, undefined);
  assert.equal(droidContext(scout, source.channel).webSearch, true);
  assert.deepEqual(droidOutputs(scout, { channel, text: "Scout" }, "[]"), []);
  assert.deepEqual(
    droidOutputs(scout, { channel, text: "Scout" }, "New launch"),
    ["New launch"],
  );
});

test("Approved research Droids can opt into web tools without losing the approval schema", () => {
  const standard = droidContext(droid, source.channel);
  assert.equal(standard.webSearch, undefined);
  const researcher = { ...droid, webResearch: true };
  const context = droidContext(researcher, source.channel);
  assert.equal(context.webSearch, true);
  assert.ok(context.schema);
  assert.deepEqual(context.schema, standard.schema);
  assert.match(context.instructions, /approval condition is satisfied/);
});

test("Script and edit Droids stay restricted even with the research flag", () => {
  for (const operation of ["script", "edit"] as const) {
    const agent = {
      ...droid,
      operation,
      webResearch: true,
      instructions: "Use WebSearch for recent model launches.",
    };
    for (const channel of [
      source.channel,
      "factory/content/scheduled-runs",
      "factory/content/editing-handoff",
      "factory/content/footage",
    ]) {
      assert.equal(droidContext(agent, channel).webSearch, undefined);
    }
  }
});

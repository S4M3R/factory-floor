import { test } from "node:test";
import assert from "node:assert/strict";
import { board } from "@vercel/board";
import { local } from "@vercel/board/backend-local";
import { latest, save } from "../src/lib/board";
import { content } from "../src/lib/content";
import { applyPlan, plan, deletionQuestion } from "../src/lib/voice/changes";
import { decision } from "../src/lib/voice/realtime";
import { sketch } from "../src/lib/voice/sketch";

test("A rewire is atomic and leaves its undo snapshot untouched", () => {
  const f = content();
  const old = f.edges.find(
    (e) => e.source === "idea-agent" && e.target === "ideas",
  )!;
  const p = applyPlan(f, {
    reply: "Change the handoff?",
    changes: [
      { op: "remove", id: old.id },
      { op: "connect", source: "idea-agent", target: "footage", filter: null },
    ],
  });
  assert.ok(p.removed.has(old.id));
  assert.ok(!p.factory.edges.some((e) => e.id === old.id));
  assert.ok(
    p.factory.edges.some(
      (e) =>
        e.source === "idea-agent" &&
        e.target === "footage" &&
        p.touched.has(e.id),
    ),
  );
  assert.deepEqual(f, content());
});

test("Multi-step edit resolves temporary IDs and keeps MCP credentials out of tools", () => {
  const f = content();
  const p = applyPlan(f, {
    reply: "Review",
    changes: [
      {
        op: "agent",
        id: "new",
        kind: "builtin",
        name: "critic",
        instructions: "Check for duplicates",
        position: { x: 300, y: 44 },
      },
      {
        op: "channel",
        id: "dest",
        path: "factory/content/unique",
        position: null,
      },
      { op: "connect", source: "new", target: "dest", filter: null },
      { op: "edit", id: "new", field: "model", value: "openai/gpt-5.4-mini" },
      {
        op: "tools",
        id: "new",
        tools: [{ name: "Example", url: "https://example.org/mcp" }],
      },
      { op: "note", id: "note1", text: "Please review", position: null },
    ],
  });
  const n = p.factory.nodes.at(-3);
  assert.ok(n?.type === "agent");
  assert.equal(n.x, 300);
  assert.equal(n.model, "openai/gpt-5.4-mini");
  assert.equal(n.tools[0].name, "Example");
  assert.equal(p.factory.edges.at(-1)?.source, n.id);
  assert.equal(p.factory.edges.at(-1)?.target, p.factory.nodes.at(-2)?.id);
  assert.throws(() =>
    applyPlan(f, {
      reply: "",
      changes: [
        {
          op: "tools",
          id: "idea-agent",
          tools: [
            { name: "Example", url: "https://user:pass@example.org/mcp" },
          ],
        },
      ],
    }),
  );
  assert.throws(() =>
    applyPlan(f, {
      reply: "",
      changes: [
        { op: "remove", id: "ideas" },
        { op: "connect", source: "ideas", target: "watcher", filter: null },
      ],
    }),
  );
  assert.deepEqual(f, content());
});

test("A model cannot call an approval operation, and ambiguous speech never approves", () => {
  assert.ok(
    !plan.safeParse({ reply: "", changes: [{ op: "approve" }] }).success,
  );
  assert.equal(decision("Yes, do it!"), true);
  assert.equal(decision("No."), false);
  assert.equal(decision("Yes, but change the name"), undefined);
  assert.equal(decision("Don't do it"), undefined);
  assert.equal(decision(""), undefined);
});

test("Board round-trips pin targets, literal @AI and review state", async () => {
  const b = board({ backend: local({ memory: true }) });
  const f = content();
  f.comments = [
    {
      id: "pin",
      nodeId: "ideas",
      x: 10,
      y: 20,
      text: "@AI rewire this",
      status: "picked up",
    },
  ];
  const saved = await save(b, f);
  assert.deepEqual((await latest(b, f.id))?.comments, saved.comments);
});

test("Group nearby strokes, keeping the new node at the center of the loop", () => {
  const f = content();
  f.nodes.push(
    {
      id: "circle",
      type: "doodle",
      x: 390,
      y: 520,
      points: [
        [-30, 0],
        [-22, -22],
        [0, -30],
        [30, 0],
        [0, 30],
        [-22, 22],
        [-30, 0],
      ],
    },
    {
      id: "line",
      type: "doodle",
      x: 390,
      y: 465,
      points: [
        [0, 25],
        [0, -25],
        [8, -17],
      ],
    },
  );
  const capture = sketch(f)!;
  assert.equal(capture.strokes.length, 2);
  assert.equal(capture.info.y, 520);
  assert.equal(capture.info.nearest[0].id, "ideas");
});

test("Only station deletions with tasks need confirmation", () => {
  const f = content();
  const snapshot = {
    tasks: [
      {
        id: "t",
        state: "ready",
        text: "Work",
        path: "factory/content/ideas",
        createdAt: "now",
      },
    ],
    agents: {},
    avatars: {},
    now: 1,
  };
  const ask = (...ids: string[]) => deletionQuestion(f, new Set(ids), snapshot);
  assert.ok(ask("ideas"));
  assert.ok(ask("watcher"));
  assert.equal(ask("plan", "videos", f.edges[0].id), undefined);
  assert.equal(ask("idea-agent"), undefined);
  assert.ok(
    deletionQuestion(f, new Set(["idea-agent"]), {
      ...snapshot,
      tasks: [
        { ...snapshot.tasks[0], actor: "worker:idea-agent", state: "claimed" },
      ],
    }),
  );
});

test("Pin coordinates cannot obscure the linked station", () => {
  const f = content();
  const channel = f.nodes.find((n) => n.id === "ideas")!;
  const p = applyPlan(f, {
    reply: "Added watcher",
    changes: [
      {
        op: "agent",
        id: "test",
        kind: "builtin",
        name: "test",
        instructions: "",
        position: { x: channel.x, y: channel.y },
      },
      { op: "connect", source: "ideas", target: "test", filter: null },
    ],
  });
  const n = p.factory.nodes.at(-1)!;
  assert.ok(Math.hypot(n.x - channel.x, n.y - channel.y) > 165);
  assert.equal(p.summary, "Added test, wired to #ideas");
});

test("Orb personal agents keep instructions in the editable note and stay external", async () => {
  const { personalKinds } = await import("../src/lib/factory");
  const { workers } = await import("../src/lib/control");
  for (const kind of personalKinds) {
    const { factory } = applyPlan(content(), {
      reply: "Added",
      changes: [
        {
          op: "agent",
          id: "external",
          name: "reviewer",
          kind,
          instructions: "Read the draft",
          position: null,
        },
        { op: "connect", source: "ideas", target: "external", filter: null },
      ],
    });
    const a = factory.nodes.at(-1);
    assert.ok(a?.type === "agent");
    assert.equal(a.note, "Read the draft");
    assert.equal(a.instructions, "");
    assert.ok(!workers(factory).some((w) => w.id === a.id));
    const edit = applyPlan(factory, {
      reply: "Edited",
      changes: [
        {
          op: "edit",
          id: a.id,
          field: "instructions",
          value: "Review the draft",
        },
      ],
    }).factory.nodes.at(-1);
    assert.ok(edit?.type === "agent");
    assert.equal(edit.note, "Review the draft");
  }
});

test("Whole-factory layout preserves dependencies, comments and original annotations", () => {
  const f = {
    ...content(),
    comments: [
      { id: "pin", text: "order everything", nodeId: "ideas", x: 20, y: 25 },
    ],
  };
  for (const direction of ["horizontal", "vertical", "grid"] as const) {
    const result = applyPlan(f, {
      reply: "",
      changes: [{ op: "layout", direction }],
    }).factory;
    assert.deepEqual(result.edges, f.edges);
    assert.deepEqual(result.comments, f.comments);
    const stations = result.nodes.filter(
      (n) => n.type === "agent" || n.type === "channel",
    );
    assert.equal(
      new Set(stations.map((n) => n.x + "," + n.y)).size,
      stations.length,
    );
    assert.deepEqual(
      result.nodes.filter((n) => n.type === "doodle" || n.type === "note"),
      f.nodes.filter((n) => n.type === "doodle" || n.type === "note"),
    );
    if (direction !== "grid") {
      const axis = direction === "horizontal" ? "x" : "y";
      for (const edge of f.edges)
        assert.ok(
          stations.find((n) => n.id === edge.source)![axis] <
            stations.find((n) => n.id === edge.target)![axis],
        );
    }
  }
});

test("Converting a new builtin to a Droid uses Factory IDs throughout subsequent model edits", () => {
  const f = content();
  const { factory } = applyPlan(f, {
    reply: "",
    changes: [
      {
        op: "agent",
        id: "new",
        kind: "builtin",
        name: "launch scout",
        instructions: "",
        position: null,
      },
      { op: "edit", id: "new", field: "kind", value: "droid" },
    ],
  });
  const scout = factory.nodes.at(-1);
  assert.ok(scout?.type === "agent");
  assert.equal(scout.kind, "droid");
  assert.equal(scout.model, "gpt-5.4-mini");
  assert.throws(
    () =>
      applyPlan(factory, {
        reply: "",
        changes: [
          {
            op: "edit",
            id: scout.id,
            field: "model",
            value: "openai/unsupported",
          },
        ],
      }),
    /Invalid model ID/,
  );
  for (const [input, expected] of [
    ["openai/gpt-5-mini", "gpt-5.4-mini"],
    ["openai/gpt-6.3-astra", "gpt-6.3-astra"],
    ["custom:private-model", "custom:private-model"],
  ]) {
    const revised = applyPlan(factory, {
      reply: "",
      changes: [
        { op: "edit", id: scout.id, field: "model", value: input },
        { op: "edit", id: scout.id, field: "name", value: "updated scout" },
      ],
    }).factory.nodes.at(-1);
    assert.ok(revised?.type === "agent");
    assert.equal(revised.model, expected);
  }
});

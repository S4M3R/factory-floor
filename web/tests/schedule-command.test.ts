import test from "node:test";
import assert from "node:assert/strict";
import { content } from "../src/lib/content";
import {
  applyPlan,
  context,
  plan,
  scheduleCommand,
} from "../src/lib/voice/changes";
import { POST } from "../src/app/api/command/route";

const command = "add a schedule to execute daily at 10am";
const timezone = "America/Los_Angeles";

test("daily schedule uses the clicked agent, with a pin taking precedence", async () => {
  const factory = content();
  for (const refs of [
    { selected: "idea-agent" },
    { selected: "research", pin: { nodeId: "idea-agent" } },
  ]) {
    const response = await POST(
      new Request("http://localhost/api/command", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          factory,
          command,
          references: JSON.stringify({ ...refs, timezone }),
        }),
      }),
    );
    assert.equal(response.status, 200);
    const result = applyPlan(factory, plan.parse((await response.json()).plan));
    assert.deepEqual([...result.touched], ["idea-agent"]);
    const n = result.factory.nodes.find((n) => n.id === "idea-agent");
    assert.ok(n?.type === "agent");
    assert.deepEqual(n.schedule, {
      enabled: true,
      cron: "0 10 * * *",
      timezone,
    });
    assert.match(result.summary, /10:00/);
  }
});
test("add to run accepts daily and everyday with the clicked target", () => {
  const f = content();
  for (const text of [
    "add to run daily at 10am",
    "Add to run everyday at 10 am",
  ]) {
    assert.deepEqual(
      scheduleCommand(f, text, "idea-agent", timezone)?.changes,
      [{ op: "schedule", id: "idea-agent", cron: "0 10 * * *", timezone }],
    );
  }
});
test("spoken edits use the same schema and preserve the schedule's task and timezone", () => {
  const factory = content();
  const n = factory.nodes.find((n) => n.id === "idea-agent");
  assert.ok(n?.type === "agent");
  n.schedule = {
    enabled: false,
    cron: "0 9 * * *",
    task: "Weekly reel",
    timezone,
  };
  assert.ok(
    context(factory).nodes.some(
      (item) =>
        "canSchedule" in item &&
        item.canSchedule &&
        "schedule" in item &&
        item.schedule === n.schedule,
    ),
  );
  const edit = scheduleCommand(
    factory,
    "Run it every day at 12:30 a.m.",
    n.id,
    "UTC",
  )!;
  const result = applyPlan(factory, plan.parse(edit));
  const updated = result.factory.nodes.find((item) => item.id === n.id);
  assert.ok(updated?.type === "agent");
  assert.deepEqual(updated.schedule, {
    ...n.schedule,
    cron: "30 0 * * *",
    enabled: true,
  });
  assert.equal(n.schedule.enabled, false);
});
test("missing or invalid targets never get an implicit note or schedule", () => {
  const f = content();
  for (const id of [undefined, "research", "agustin", "gone"]) {
    assert.deepEqual(scheduleCommand(f, command, id)?.changes, []);
    assert.throws(() =>
      applyPlan(f, {
        reply: "",
        changes: [
          { op: "schedule", id: id ?? "", cron: "0 10 * * *", timezone },
        ],
      }),
    );
  }
  assert.equal(
    scheduleCommand(f, "schedule script-droid daily at 10am", "idea-agent"),
    undefined,
  );
  assert.throws(
    () =>
      applyPlan(f, {
        reply: "",
        changes: [
          { op: "schedule", id: "idea-agent", cron: "0 30 * * *", timezone },
        ],
      }),
    /Invalid schedule/,
  );
});

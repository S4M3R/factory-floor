import test from "node:test";
import assert from "node:assert/strict";
import { board } from "@vercel/board";
import { local } from "@vercel/board/backend-local";
import { externalPickup } from "../src/lib/external-pickup";
import { content } from "../src/lib/content";
import type { Agent } from "../src/lib/factory";
import { delivery } from "../src/lib/control";

test("Manual external pickup requires the exact version, wired queue, production and unassigned ready task", async () => {
  const f = content(),
    a = f.nodes.find((n): n is Agent => n.id === "script-droid")!;
  const b = board({ backend: local({ memory: true }) });
  const { task } = await b
    .as("chief-of-staff")
    .tasks.create("factory/content/approved", { text: "Approved by Agustin" });
  const m = (await b.thread(task.id)).message;
  const previous = { ...process.env };
  try {
    process.env.VERCEL_ENV = "production";
    process.env.VERCEL_PROJECT_ID = "test";
    m.task!.owner = "vercel:user:other";
    const wake = delivery.parse({
      agent: a.id,
      factory: f.id,
      taskId: m.id,
      externalVersion: m.version,
      run: crypto.randomUUID(),
    });
    assert.equal(externalPickup(f, a, m, wake.externalVersion!), true);
    assert.equal(externalPickup(f, a, m, m.version + 1), false);
    assert.equal(externalPickup({ ...f, edges: [] }, a, m, m.version), false);
    assert.equal(
      externalPickup(
        f,
        a,
        { ...m, task: { ...m.task!, for: "another" } },
        m.version,
      ),
      false,
    );
    assert.equal(
      externalPickup(
        f,
        a,
        { ...m, task: { ...m.task!, state: "completed" } },
        m.version,
      ),
      false,
    );
    assert.equal(
      externalPickup(
        f,
        a,
        { ...m, task: { ...m.task!, owner: "vercel:project:test:preview" } },
        m.version,
      ),
      false,
    );
    process.env.VERCEL_ENV = "preview";
    assert.equal(externalPickup(f, a, m, m.version), false);
  } finally {
    process.env = previous;
  }
});

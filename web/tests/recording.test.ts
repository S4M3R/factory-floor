import { driveTools } from "../agents/drive-tools.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHmac, randomUUID } from "node:crypto";
import { recording } from "../src/lib/recording";

test("Board's Linear provider imports issue state but no native video attachment", async () => {
  const { createLinearAdapter } = await import("@chat-adapter/linear");
  const { linear, teams } = await import("@vercel/board/sync-linear");
  const webhookSecret = randomUUID();
  const adapter = createLinearAdapter({
    clientId: randomUUID(),
    clientSecret: randomUUID(),
    webhookSecret,
    mode: "comments",
  });
  const provider = linear({ adapter }, teams({ TEST: recording }));
  const url = "https://uploads.linear.app/" + randomUUID() + "/recording.mp4";
  const body = JSON.stringify({
    type: "Issue",
    action: "update",
    webhookTimestamp: Date.now(),
    webhookId: randomUUID(),
    actor: { type: "user", id: randomUUID() },
    data: {
      id: randomUUID(),
      identifier: "TEST-1",
      title: "Record",
      state: { type: "completed" },
      description: "[recording.mp4](" + url + ")",
      attachments: [{ url }],
    },
  });
  const events = [];
  const response = await provider.receive(
    "linear",
    new Request("https://localhost/api/board/webhooks/linear", {
      method: "POST",
      body,
      headers: {
        "Content-Type": "application/json",
        "linear-signature": createHmac("sha256", webhookSecret)
          .update(body)
          .digest("hex"),
      },
    }),
    async ({ event }) => {
      assert.equal(event.kind, "lifecycle");
      assert.equal(event.labels.state, "completed");
      assert.ok(event.body?.includes(url));
      assert.equal("files" in event, false);
      events.push(event);
    },
  );
  assert.equal(response.status, 200);
  assert.equal(events.length, 1);
});

import { board } from "@vercel/board";
import { local } from "@vercel/board/backend-local";
import { footage, needsClip, recordingText } from "../src/lib/recording";
import { content } from "../src/lib/content";
import { type Agent } from "../src/lib/factory";
import { channels, settle } from "../src/lib/pipeline";
import { finishRecording } from "../src/lib/linear";
import { findClip } from "../src/lib/clip";

const drive =
  "https://drive.google.com/file/d/" + randomUUID() + "/view?usp=sharing";

test("Script → Linear state → one dependent edit, with evidence and a Drive comment", async () => {
  const b = board({ backend: local({ memory: true }) });
  const f = content();
  const station = (id: string) =>
    f.nodes.find((n): n is Agent => n.type === "agent" && n.id === id)!;
  assert.equal(channels(f, station("edit-droid"), true)[0].path, footage);
  const { task } = await b.tasks.create(
    "factory/content/approved",
    "# Film\n\n- Z-1 · https://example.com/owned\n- M-1 · https://example.com/ref",
  );
  const [id] = await settle(
    b,
    f,
    station("script-droid"),
    await b.tasks.claim(task.id),
    ["# Script · Film\n\n## Script\nSpeak\n\n## Shot list\nCut"],
  );
  const root = (await b.thread(id)).message;
  assert.equal(root.channel, recording);
  assert.equal(root.task?.state, "ready");
  assert.match(
    root.text,
    /^Record: Film\n[\s\S]*## Script[\s\S]*## Shot list[\s\S]*## Sources[\s\S]*Z-1[\s\S]*M-1/,
  );
  await b.reply(id, "[Take](" + drive + ")");
  await b.label(id, { set: { state: "started" } });
  await finishRecording(b, await b.thread(id), []);
  assert.equal((await b.threads({ channel: footage })).threads.length, 0);
  await b.label(id, { set: { state: "completed" } });
  await finishRecording(b, await b.thread(id), []);
  await finishRecording(b, await b.thread(id), []);
  assert.equal((await b.thread(id)).message.task?.state, "completed");
  const { threads } = await b.threads({ channel: footage });
  assert.equal(threads.length, 1);
  const edit = threads[0].message;
  assert.deepEqual(edit.task?.needs, [id]);
  assert.equal(edit.task?.state, "blocked");
  assert.ok(needsClip("blocked", "drive"));
  assert.ok(edit.text.includes(drive));
  assert.equal(edit.labels["factory.clip"], "drive");
  assert.ok(recordingText("# Film", "a".repeat(12000)).length <= 10000);
});

test("A completion with no media holds footage until a clip is provided", async () => {
  const b = board({ backend: local({ memory: true }) });
  const { task } = await b.tasks.create(recording, {
    text: "Record: Film",
    labels: { state: "completed" },
  });
  await finishRecording(b, await b.thread(task.id), []);
  assert.equal(
    (await b.threads({ channel: footage })).threads[0].message.task?.state,
    "blocked",
  );
});

test("Drive folders and uploaded files are recognized without trusting third-party hosts", () => {
  const folder = "https://drive.google.com/drive/u/0/folders/" + randomUUID();
  assert.equal(findClip([folder])?.url, folder);
  assert.equal(
    findClip(["https://drive.google.com.evil.test/file/d/123"]),
    undefined,
  );
  assert.equal(
    findClip(["https://uploads.linear.app@evil.test/upload"]),
    undefined,
  );
  const upload =
    "https://uploads.linear.app/" + randomUUID() + "/" + randomUUID();
  assert.equal(findClip([folder, upload])?.kind, "linear");
  assert.equal(
    findClip(["[take.mov](" + upload + "?signature=private)"])?.url,
    upload,
  );
});

test("Board video on the thread follows the recording into footage", async () => {
  const b = board({ backend: local({ memory: true }) });
  const { task } = await b.tasks.create(recording, {
    text: "Record: Film",
    labels: { state: "completed" },
  });
  const file = await b.upload({
    name: "take.mp4",
    type: "video/mp4",
    data: new Uint8Array([0, 0, 0, 24, 102, 116, 121, 112]),
  });
  await b.reply(task.id, { text: "take", attachments: [file] });
  await finishRecording(b, await b.thread(task.id), []);
  const edit = (await b.threads({ channel: footage })).threads[0].message;
  assert.equal(edit.attachments[0].id, file.id);
});

test("Drive retrieval selects only installed, allowed Factory read tools", () => {
  const tool = (id: string, source = "connector", allowed = true) => ({
    id,
    source,
    allowed,
  });
  assert.deepEqual(
    driveTools([
      tool("google_drive__download_file"),
      tool("google_workspace__drive_list_files"),
      tool("google_drive__get_file", "mcp"),
      tool("google_drive__search_files", "connector", false),
      tool("google_drive__delete_file"),
      tool("google_drive__update_file"),
      tool("google_workspace__send_mail"),
      tool("Execute", "native"),
    ]),
    ["google_drive__download_file", "google_workspace__drive_list_files"],
  );
  assert.deepEqual(driveTools([]), []);
});

test("Unlabelled manual footage accepts a clip before pickup or after failure", () => {
  for (const state of ["ready", "failed"]) {
    assert.ok(needsClip(state));
    assert.ok(!needsClip(state, "board"));
  }
  for (const state of [
    "claimed",
    "completed",
    "waiting",
    "blocked",
    "canceled",
  ])
    assert.ok(!needsClip(state));
});

test("Linked clips can be replaced only when missing or failed", () => {
  assert.ok(needsClip("blocked", "missing"));
  assert.ok(needsClip("failed", "drive"));
  assert.ok(needsClip("failed", "linear"));
  assert.ok(!needsClip("ready", "drive"));
  assert.ok(!needsClip("claimed", "drive"));
  assert.ok(!needsClip("completed", "drive"));
  assert.ok(!needsClip("failed", "board"));
});

test("Recording links work with the issue label alone and project-qualified sync receipts", async () => {
  const { recordingLink } = await import("../src/lib/recording");
  const { recordingIssueId } = await import("../src/lib/linear");
  assert.equal(
    recordingLink({ issue: "ZEL-316", state: "triage" }),
    "https://linear.app/zelto-ai/issue/ZEL-316",
  );
  assert.equal(recordingLink({ issue: "ZEL-316/redirect" }), undefined);
  assert.equal(recordingLink({ issue: "OTHER-316" }), undefined);
  const id = randomUUID();
  const target = {
    key: "sleigh-the-backlog/linear",
    message: "issue",
    thread: "linear:ZEL:" + id,
  };
  assert.equal(recordingIssueId([target], "ZEL"), id);
  assert.equal(recordingIssueId([{ ...target, key: "linear" }], "ZEL"), id);
  assert.equal(
    recordingIssueId([{ ...target, key: "unrelated/linear" }], "ZEL"),
    undefined,
  );
  assert.equal(recordingIssueId([target], "ABC"), undefined);
  assert.equal(
    recordingIssueId([{ ...target, thread: target.thread + ":c:123" }], "ZEL"),
    undefined,
  );
});

test("The latest editor revision replaces a stale brief without trusting Linear comments", async () => {
  const { revisedScript } = await import("../src/lib/recording");
  const edit = {
    text: "## Founder film · Revised recording brief\n\nReference link\n\n## Script\nNew hook",
    by: { actor: "app", principal: "app" },
  };
  const mirrored = { ...edit, by: { actor: "app+linear", principal: "app" } };
  assert.equal(revisedScript([mirrored], "app"), undefined);
  assert.equal(revisedScript([{ ...edit, deleted: true }], "app"), undefined);
  assert.equal(
    revisedScript([edit, mirrored], "app", "clip"),
    "# Script · Founder film\n\nclip\n\n## Script\nNew hook",
  );
});

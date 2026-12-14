import assert from "node:assert/strict";
import test from "node:test";
import type { Sandbox } from "@vercel/sandbox";
import { transcribe } from "../agents/transcribe";

const sb = {
  async runCommand(cmd: { cmd: string; args: string[]; env?: object }) {
    assert.equal(cmd.cmd, "./ffmpeg");
    assert.equal(cmd.env, undefined);
    assert.ok(cmd.args.includes("public/recording.mp4"));
    assert.equal(cmd.args[cmd.args.indexOf("-t") + 1], "120");
    return { exitCode: 0 };
  },
  async readFileToBuffer() {
    return Buffer.from([1, 2, 3]);
  },
} as unknown as Sandbox;

test("Reels use word timestamps and a worker-only key", async (t) => {
  const previous = process.env.ELEVENLABS_API_KEY;
  delete process.env.ELEVENLABS_API_KEY;
  t.after(() => {
    if (previous !== undefined) process.env.ELEVENLABS_API_KEY = previous;
  });
  const key = process.env.OPENAI_API_KEY;
  process.env.OPENAI_API_KEY = "unit-test";
  t.after(() => {
    if (key === undefined) delete process.env.OPENAI_API_KEY;
    else process.env.OPENAI_API_KEY = key;
  });
  const signal = new AbortController().signal;
  const request = t.mock.method(
    globalThis,
    "fetch",
    async (url: string, opts: RequestInit) => {
      assert.equal(url, "https://api.openai.com/v1/audio/transcriptions");
      assert.equal(
        new Headers(opts.headers).get("Authorization"),
        "Bearer unit-test",
      );
      const form = opts.body as FormData;
      assert.equal(form.get("model"), "whisper-1");
      assert.equal(form.get("timestamp_granularities[]"), "word");
      assert.equal(form.get("response_format"), "verbose_json");
      assert.equal((form.get("file") as File).size, 3);
      return Response.json({
        words: [
          null,
          { word: " Hola ", start: -0.01, end: 0.6 },
          { word: " ", start: 0.6, end: 0.7 },
          { word: "mundo", start: 0.5, end: 1 },
          { word: "late", start: 122, end: 125 },
        ],
      });
    },
  );
  assert.deepEqual(await transcribe(sb, signal), [
    { word: "Hola", start: 0, end: 0.6 },
    { word: "mundo", start: 0.6, end: 1 },
  ]);
  request.mock.mockImplementation(async () => Response.json({ words: [] }));
  await assert.rejects(transcribe(sb, signal), /No timed speech/);
  request.mock.mockImplementation(
    async () => new Response("sensitive text", { status: 429 }),
  );
  await assert.rejects(transcribe(sb, signal), {
    message: "OpenAI transcription failed (HTTP 429).",
  });
  await assert.rejects(
    transcribe(
      {
        ...sb,
        readFileToBuffer: async () => Buffer.alloc(25_000_001),
      } as unknown as Sandbox,
      signal,
    ),
    /25 MB/,
  );
  await assert.rejects(transcribe(sb, AbortSignal.abort()), {
    name: "AbortError",
  });
  assert.equal(request.mock.callCount(), 3);
});

test("Scribe word timing skips spacing and keeps audio credentials on the server", async (t) => {
  const previous = process.env.ELEVENLABS_API_KEY;
  process.env.ELEVENLABS_API_KEY = "test";
  t.after(() => {
    if (previous === undefined) delete process.env.ELEVENLABS_API_KEY;
    else process.env.ELEVENLABS_API_KEY = previous;
  });
  t.mock.method(globalThis, "fetch", async (url: string, opts: RequestInit) => {
    assert.equal(url, "https://api.elevenlabs.io/v1/speech-to-text");
    assert.equal((opts.body as FormData).get("model_id"), "scribe_v2");
    return Response.json({
      words: [
        { type: "spacing", text: " ", start: 0, end: 0.1 },
        { type: "word", text: "Hola", start: 0.1, end: 0.6 },
      ],
    });
  });
  assert.deepEqual(await transcribe(sb, AbortSignal.timeout(5000)), [
    { word: "Hola", start: 0.1, end: 0.6 },
  ]);
});

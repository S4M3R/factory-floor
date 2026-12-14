import type { Sandbox } from "@vercel/sandbox";

type Word = { word: string; start: number; end: number };
const maxSeconds = 120;

// captions.py requires non-overlapping word intervals on the final timeline.
function captionWords(data: unknown): Word[] {
  const words: Word[] = [];
  if (Array.isArray(data)) {
    for (const item of data) {
      if (
        typeof item?.word !== "string" ||
        !item.word.trim() ||
        !Number.isFinite(item.start) ||
        !Number.isFinite(item.end)
      )
        continue;
      const start = Math.max(words.at(-1)?.end ?? 0, item.start);
      const end = Math.min(item.end, maxSeconds);
      if (end > start) words.push({ word: item.word.trim(), start, end });
    }
  }
  if (!words.length)
    throw Error("No timed speech found. Choose a recording with clear audio.");
  return words;
}

export async function transcribe(
  sb: Sandbox,
  signal: AbortSignal,
): Promise<Word[]> {
  signal.throwIfAborted();
  const key = process.env.OPENAI_API_KEY?.trim();
  const eleven = process.env.ELEVENLABS_API_KEY?.trim();
  if (!key && !eleven)
    throw Error("Connect ElevenLabs or OpenAI for V11 transcription.");
  const audio = "speech.mp3";
  const extracted = await sb.runCommand({
    cmd: "./ffmpeg",
    args: [
      "-nostdin",
      "-v",
      "error",
      "-y",
      "-protocol_whitelist",
      "file",
      "-i",
      "public/recording.mp4",
      "-map",
      "0:a:0",
      "-vn",
      "-t",
      String(maxSeconds),
      "-ac",
      "1",
      "-ar",
      "16000",
      "-c:a",
      "libmp3lame",
      "-b:a",
      "64k",
      audio,
    ],
    signal,
  });
  if (extracted.exitCode !== 0)
    throw Error("Could not extract speech. Check the recording’s audio track.");
  const bytes = await sb.readFileToBuffer({ path: audio }, { signal });
  if (!bytes?.length) throw Error("The recording has no audio.");
  if (bytes.length > 25_000_000)
    throw Error("Transcription audio exceeds 25 MB.");
  const form = new FormData();
  form.set(
    "file",
    new Blob([new Uint8Array(bytes)], { type: "audio/mpeg" }),
    audio,
  );
  if (eleven) {
    form.set("model_id", "scribe_v2");
    form.set("timestamps_granularity", "word");
    form.set("tag_audio_events", "false");
    const response = await fetch(
      "https://api.elevenlabs.io/v1/speech-to-text",
      {
        method: "POST",
        headers: { "xi-api-key": eleven },
        body: form,
        signal: AbortSignal.any([signal, AbortSignal.timeout(45000)]),
      },
    );
    if (response.ok) {
      const result = await response.json();
      const tokens = Array.isArray(result.words) ? result.words : [];
      return captionWords(
        tokens
          .filter((w: { type: string }) => w?.type === "word")
          .map((w: { text: string; start: number; end: number }) => ({
            word: w.text,
            start: w.start,
            end: w.end,
          })),
      );
    }
    if (!key || ![401, 403, 429, 500, 502, 503, 504].includes(response.status))
      throw Error(
        "ElevenLabs transcription failed (HTTP " + response.status + ").",
      );
    form.delete("model_id");
    form.delete("timestamps_granularity");
    form.delete("tag_audio_events");
  }
  form.set("model", "whisper-1");
  form.set("response_format", "verbose_json");
  form.set("timestamp_granularities[]", "word");
  const response = await fetch(
    "https://api.openai.com/v1/audio/transcriptions",
    {
      method: "POST",
      headers: { Authorization: "Bearer " + key },
      body: form,
      signal: AbortSignal.any([signal, AbortSignal.timeout(60000)]),
    },
  );
  if (!response.ok)
    throw Error("OpenAI transcription failed (HTTP " + response.status + ").");
  const result = await response.json();
  return captionWords(result?.words);
}

import { z } from "zod";

export const scoreMood = z.enum(["warm", "curious", "focused", "uplifting"]);
const palette = {
  warm: "Muted keys, warm bass, brushed percussion, 84 BPM",
  curious: "Playful marimba, soft synth pulses and sparse rim taps, 96 BPM",
  focused:
    "Minimal electronic groove with subtle analog synth and muted plucks, 96 BPM",
  uplifting: "Light acoustic guitar, airy keys and gentle syncopation, 108 BPM",
};

// Only send a musical direction, never a transcript or source video.
export async function compose(
  mood: unknown,
  seconds: number,
  signal: AbortSignal,
) {
  const key = process.env.ELEVENLABS_API_KEY;
  if (!key) throw Error("ElevenLabs music is not connected.");
  const style = palette[scoreMood.parse(mood)];
  const result = await fetch(
    "https://api.elevenlabs.io/v1/music?output_format=mp3_44100_128",
    {
      method: "POST",
      headers: { "xi-api-key": key, "content-type": "application/json" },
      body: JSON.stringify({
        prompt:
          style +
          ". Seamlessly looping instrumental underscore for a spoken documentary. Keep room for the voice, no lead solos, no vocals, no dramatic transitions.",
        model_id: "music_v1",
        force_instrumental: true,
        music_length_ms: Math.min(
          20000,
          Math.max(3000, Math.ceil(seconds * 1000)),
        ),
      }),
      signal: AbortSignal.any([signal, AbortSignal.timeout(60000)]),
    },
  );
  if (!result.ok || !result.headers.get("content-type")?.startsWith("audio/"))
    throw Error("ElevenLabs music unavailable (HTTP " + result.status + ").");
  const audio = Buffer.from(await result.arrayBuffer());
  if (audio.length < 1024 || audio.length > 3000000)
    throw Error("Invalid music track");
  return audio;
}

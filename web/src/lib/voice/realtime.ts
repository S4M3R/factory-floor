import { plan, type Plan } from "./changes";

export type Phase =
  "idle" | "connecting" | "listening" | "thinking" | "speaking";
type Callbacks = {
  phase: (phase: Phase) => void;
  heard: (text: string) => void;
  level: (scale: number) => void;
  reply: (text: string) => void;
  error: (message: string) => void;
  inspect: (id: string) => unknown;
  context: (heard: string) => { text: string; image?: string };
  apply: (p: Plan) => string;
  confirm: (text: string) => boolean;
  drawing: () => boolean;
};

// Only a separate, unambiguous user turn can confirm a pending deletion.
export function decision(text: string) {
  const phrase = text
    .toLowerCase()
    .replace(/[.,!?¡¿]/g, "")
    .trim()
    .replace(/\s+/g, " ");
  if (
    /^(yes( please| do it| go ahead)?|do it|accept|approve|apply it|go ahead|sí|sí hazlo|dale)$/.test(
      phrase,
    )
  )
    return true;
  if (
    /^(no( thanks| thank you)?|cancel|reject|discard|don't|no lo hagas)$/.test(
      phrase,
    )
  )
    return false;
}

// Sample locally, without connecting the microphone to a playback destination.
function measureMic(stream: MediaStream, level: Callbacks["level"]) {
  if (
    matchMedia("(prefers-reduced-motion: reduce)").matches ||
    !window.AudioContext
  )
    return;
  const context = new AudioContext();
  const analyser = context.createAnalyser();
  analyser.fftSize = 1024;
  context.createMediaStreamSource(stream).connect(analyser);
  const samples = new Float32Array(analyser.fftSize);
  let frame = 0;
  function read() {
    analyser.getFloatTimeDomainData(samples);
    let power = 0;
    for (const sample of samples) power += sample * sample;
    const rms = Math.sqrt(power / samples.length);
    level(1 + Math.min(0.105, rms * 0.82));
    frame = requestAnimationFrame(read);
  }
  read();
  return () => {
    cancelAnimationFrame(frame);
    level(1);
    void context.close();
  };
}
// Keep the peer open across turns. Mute input during model output to avoid echo.
export function startVoice(cb: Callbacks) {
  const abort = new AbortController();
  const audio = new Audio();
  audio.autoplay = true;
  let peer: RTCPeerConnection | undefined;
  let stream: MediaStream | undefined;
  let stopMeter: (() => void) | undefined;
  let channel: RTCDataChannel;
  let requested = false,
    playing = false,
    done = false;
  let rounds = 0,
    answer = "";
  const words = new Map<string, string>();
  const pending = new Set<string>();
  const transcript = () => [...words.values()].join(" ").trim();
  let timeout: ReturnType<typeof setTimeout>;
  let settle: ReturnType<typeof setTimeout>;
  function limit(ms: number) {
    clearTimeout(timeout);
    timeout = setTimeout(() => fail("Voice timed out. Try again or type."), ms);
  }
  function close() {
    if (abort.signal.aborted) return;
    abort.abort();
    stopMeter?.();
    clearTimeout(timeout);
    clearTimeout(settle);
    stream?.getTracks().forEach((t) => t.stop());
    peer?.close();
    audio.pause();
    audio.srcObject = null;
    cb.phase("idle");
  }
  function fail(message: string) {
    if (abort.signal.aborted) return;
    close();
    cb.error(message);
  }
  function send(event: object) {
    if (channel.readyState !== "open") throw Error("Disconnected");
    channel.send(JSON.stringify(event));
  }
  function respond(final = false) {
    send({
      type: "response.create",
      response: {
        tool_choice: final ? "none" : "required",
        output_modalities: [final ? "audio" : "text"],
      },
    });
  }
  function listen() {
    if (abort.signal.aborted) return;
    clearTimeout(settle);
    words.clear();
    pending.clear();
    rounds = 0;
    answer = "";
    requested = playing = done = false;
    stream?.getAudioTracks().forEach((t) => {
      t.enabled = true;
    });
    cb.phase("listening");
    limit(120000);
  }
  function submit() {
    if (requested || pending.size || abort.signal.aborted) return;
    const heard = transcript();
    if (!heard) return listen();
    if (cb.drawing()) {
      settle = setTimeout(submit, 200);
      return;
    }
    requested = true;
    stream?.getAudioTracks().forEach((t) => {
      t.enabled = false;
    });
    cb.phase("thinking");
    if (cb.confirm(heard)) return listen();
    try {
      const { text, image } = cb.context(heard);
      send({
        type: "conversation.item.create",
        item: {
          type: "message",
          role: "user",
          content: [
            { type: "input_text", text },
            ...(image ? [{ type: "input_image", image_url: image }] : []),
          ],
        },
      });
      limit(40000);
      respond();
    } catch {
      fail("Could not send this drawing. Try a smaller sketch.");
    }
  }
  type Output = {
    type: string;
    name: string;
    arguments: string;
    call_id: string;
  };
  function processResponse(response: { status: string; output: Output[] }) {
    if (response.status !== "completed") throw Error();
    answer = "";
    const calls = response.output.filter((o) => o.type === "function_call");
    if (!calls.length) {
      done = true;
      if (!playing)
        settle = setTimeout(() => {
          if (!playing) listen();
        }, 1500);
      return;
    }
    if (++rounds > 3) throw Error();
    let final = false;
    for (const call of calls) {
      let output: unknown;
      try {
        const args = JSON.parse(call.arguments);
        if (call.name === "inspect_node") output = cb.inspect(args.id);
        else if (call.name === "edit_factory" && !final) {
          const parsed = plan.safeParse(args);
          output = parsed.success
            ? cb.apply(parsed.data)
            : "Which change should I make?";
          final = true;
        } else output = "Unexpected tool. No change.";
      } catch {
        output = "Which change should I make?";
        final = true;
      }
      send({
        type: "conversation.item.create",
        item: {
          type: "function_call_output",
          call_id: call.call_id,
          output: JSON.stringify(output),
        },
      });
    }
    respond(final || rounds === 3);
  }
  async function connect(retry = true): Promise<void> {
    cb.phase("connecting");
    limit(30000);
    const { signal } = abort;
    if (!navigator.mediaDevices?.getUserMedia || !window.RTCPeerConnection)
      return fail("Voice needs microphone access in a secure browser.");
    stream ??= await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true },
    });
    if (signal.aborted) {
      stream.getTracks().forEach((t) => t.stop());
      return;
    }
    const track = stream.getAudioTracks()[0];
    track.enabled = false;
    track.onended = () =>
      fail("Microphone disconnected. Press the orb to reconnect.");
    const res = await fetch("/api/voice", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      signal,
    });
    const data = await res.json();
    if (retry && res.status === 502 && !signal.aborted) return connect(false);
    if (!res.ok) return fail(data.error || "Voice unavailable. Type instead.");
    if (signal.aborted) return;
    const pc = (peer = new RTCPeerConnection());
    pc.onconnectionstatechange = () => {
      if (pc.connectionState === "failed")
        fail("Voice disconnected. Type instead.");
    };
    pc.ontrack = (e) => {
      audio.srcObject = e.streams[0] ?? new MediaStream([e.track]);
      void audio.play().catch(() => {
        if (!signal.aborted) cb.reply("Audio blocked. Read the captions.");
      });
    };
    pc.addTrack(track, stream);
    channel = pc.createDataChannel("oai-events");
    channel.onopen = () => {
      if (signal.aborted) return;
      track.enabled = true;
      try {
        if (stream) stopMeter = measureMic(stream, cb.level);
      } catch {
        /* WebRTC can run without Web Audio. */
      }
      listen();
    };
    channel.onclose = () => fail("Voice disconnected. Type instead.");
    channel.onmessage = ({ data }) => {
      if (signal.aborted) return;
      try {
        const e = JSON.parse(data);
        switch (e.type) {
          case "input_audio_buffer.speech_started":
            if (requested) break;
            clearTimeout(settle);
            limit(120000);
            if (!words.size) {
              cb.heard("");
              cb.reply("");
            }
            pending.add(e.item_id);
            words.set(e.item_id, "");
            break;
          case "conversation.item.input_audio_transcription.delta":
            if (requested || !pending.has(e.item_id)) break;
            words.set(e.item_id, (words.get(e.item_id) ?? "") + e.delta);
            cb.heard(transcript());
            break;
          case "conversation.item.input_audio_transcription.completed":
            if (requested || !pending.has(e.item_id)) break;
            words.set(e.item_id, e.transcript);
            pending.delete(e.item_id);
            cb.heard(transcript());
            if (!pending.size) {
              clearTimeout(settle);
              settle = setTimeout(submit, 250);
            }
            break;
          case "response.output_audio_transcript.delta":
            answer += e.delta;
            cb.reply(answer);
            break;
          case "output_audio_buffer.started":
            playing = true;
            cb.phase("speaking");
            break;
          case "output_audio_buffer.stopped":
            playing = false;
            if (done) listen();
            else cb.phase("thinking");
            break;
          case "response.done":
            processResponse(e.response);
            break;
          case "conversation.item.input_audio_transcription.failed":
            if (!requested) {
              cb.reply("I missed that. Please say it again.");
              listen();
            }
            break;
          case "error":
            fail("Realtime could not process this turn. Try again or type.");
            break;
        }
      } catch {
        fail("Could not complete the voice request. Try typing.");
      }
    };
    const offer = await pc.createOffer();
    await pc.setLocalDescription(offer);
    const reconnect = () => {
      if (signal.aborted) return;
      channel.onclose = null;
      channel.onopen = null;
      channel.onmessage = null;
      pc.onconnectionstatechange = null;
      pc.ontrack = null;
      pc.close();
      void connect(false).catch(() =>
        fail("Could not reconnect. Try again or type."),
      );
    };
    try {
      const result = await fetch("https://api.openai.com/v1/realtime/calls", {
        method: "POST",
        body: offer.sdp,
        signal: AbortSignal.any([signal, AbortSignal.timeout(10000)]),
        headers: {
          "Content-Type": "application/sdp",
          Authorization: "Bearer " + data.token,
        },
      });
      if (!result.ok) throw Error();
      await pc.setRemoteDescription({
        type: "answer",
        sdp: await result.text(),
      });
    } catch (error) {
      if (!retry) throw error;
      return reconnect();
    }
    // Some networks complete ICE but stall before the data channel opens.
    // Retry once with a fresh secret while the microphone is still muted.
    if (retry && channel.readyState !== "open" && !signal.aborted) {
      clearTimeout(timeout);
      timeout = setTimeout(reconnect, 8000);
    }
  }
  void connect().catch((e) =>
    fail(
      e.name === "NotAllowedError"
        ? "Microphone denied. You can type instead."
        : "Could not start voice. Check your microphone or type instead.",
    ),
  );
  return { close };
}

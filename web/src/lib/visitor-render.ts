// Local export only. No media or rendered frames leave the browser.
const width = 720;
const height = 1280;
const clamp = (x: number) => Math.min(1, Math.max(0, x));
const ease = (x: number) => 1 - (1 - clamp(x)) ** 3;
const tau = Math.PI * 2;
const accent = "#ffb347";
const white = "#f3f6ff";
type Context = CanvasRenderingContext2D;

function typography(ctx: Context, text: string, large: boolean) {
  for (let size = large ? 100 : 80; size >= 32; size -= 4) {
    const font = `bold ${size}px Arial, sans-serif`;
    ctx.font = font;
    const rows: string[] = [];
    let line = "";
    for (const part of text.split(/\s+/)) {
      const next = line ? line + " " + part : part;
      if (ctx.measureText(next).width <= 598) line = next;
      else {
        if (line) rows.push(line);
        line = "";
        for (const letter of part) {
          if (ctx.measureText(line + letter).width > 598) {
            rows.push(line);
            line = "";
          }
          line += letter;
        }
      }
    }
    if (line) rows.push(line);
    if (rows.length * size * 1.08 <= 540) return { font, size, rows };
  }
  throw Error("Shorten the text in each scene to fit the video.");
}

function blueprint(ctx: Context, time: number, index: number) {
  const g = ctx.createLinearGradient(0, 0, width, height);
  g.addColorStop(0, "#061b43");
  g.addColorStop(0.56, "#1156ad");
  g.addColorStop(1, "#082452");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, width, height);
  ctx.strokeStyle = "#badcff19";
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let i = -1; i < 22; i++) {
    const x = i * 64 + ((time * 10) % 64);
    ctx.moveTo(x, 0);
    ctx.lineTo(x, height);
    ctx.moveTo(0, i * 64);
    ctx.lineTo(width, i * 64);
  }
  ctx.stroke();
  ctx.save();
  ctx.translate(360 + 42 * Math.sin(time * 0.6), 348);
  ctx.rotate(time * 0.26 + index * 0.51);
  for (let i = 0; i < 12; i++) {
    ctx.rotate(0.23);
    ctx.beginPath();
    const radius = 240 + 20 * Math.sin(0.8 * time + i * 0.35);
    ctx.ellipse(0, 0, radius, 89 + 27 * Math.cos(time * 0.9), 0, 0, tau);
    ctx.strokeStyle = i === 0 ? accent : "#b4e6ffb0";
    ctx.lineWidth = i === 0 ? 5 : 2;
    ctx.stroke();
    if (i % 3 === 0) {
      ctx.beginPath();
      ctx.arc(radius, 0, i === 0 ? 15 : 7, 0, tau);
      ctx.fillStyle = i === 0 ? accent : white;
      ctx.fill();
    }
  }
  ctx.restore();
}

function draw(
  ctx: Context,
  cards: ReturnType<typeof typography>[],
  time: number,
  duration: number,
  clip?: HTMLVideoElement,
) {
  const progress = clamp(time / duration) * cards.length;
  const index = Math.min(cards.length - 1, Math.floor(progress));
  const phase = progress - index;
  const card = cards[index];
  if (clip) {
    const scale = Math.max(width / clip.videoWidth, height / clip.videoHeight);
    const w = clip.videoWidth * scale,
      h = clip.videoHeight * scale;
    ctx.drawImage(clip, (width - w) / 2, (height - h) / 2, w, h);
  } else blueprint(ctx, time, index);
  const shade = ctx.createLinearGradient(0, 0, 0, height);
  shade.addColorStop(0, "#03142c99");
  shade.addColorStop(0.25, "#03142c00");
  shade.addColorStop(0.52, "#03142c66");
  shade.addColorStop(1, "#03142cfa");
  ctx.fillStyle = shade;
  ctx.fillRect(0, 0, width, height);
  const number = (n: number) => String(n).padStart(2, "0");
  ctx.font = 'bold 22px "IBM Plex Mono", monospace';
  ctx.fillStyle = white;
  ctx.fillText("FACTORY FLOOR", 58, 102);
  ctx.fillText(number(index + 1) + " / " + number(cards.length), 556, 102);
  const gap = 8;
  const segment = (604 + gap) / cards.length - gap;
  for (let i = 0; i < cards.length; i++) {
    const x = 58 + i * (segment + gap);
    ctx.fillStyle = "#ffffff55";
    ctx.fillRect(x, 122, segment, 5);
    ctx.fillStyle = accent;
    ctx.fillRect(x, 122, segment * clamp(progress - i), 5);
  }
  const top = 850 - card.rows.length * card.size * 0.54;
  ctx.save();
  ctx.globalAlpha = index === cards.length - 1 ? 1 : clamp((1 - phase) * 12);
  ctx.fillStyle = accent;
  ctx.fillRect(58, top - 27, 112 * ease(phase * 5), 7);
  ctx.font = card.font;
  ctx.textBaseline = "top";
  ctx.shadowColor = "#05132388";
  ctx.shadowBlur = 18;
  card.rows.forEach((line, i) => {
    const enter = ease((phase - i * 0.016) * 6);
    ctx.save();
    ctx.globalAlpha *= enter;
    ctx.fillStyle = i === card.rows.length - 1 && i > 0 ? accent : white;
    ctx.fillText(line, 56, top + card.size * 1.08 * i + (1 - enter) * 44);
    ctx.restore();
  });
  ctx.restore();
}

function loadClip(clip: HTMLVideoElement, url: string, signal: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    const timeout = setTimeout(
      () => end(Error("Timed out opening the video.")),
      15000,
    );
    const abort = () => end(signal.reason);
    function end(error?: unknown) {
      clearTimeout(timeout);
      signal.removeEventListener("abort", abort);
      clip.onloadeddata = clip.onerror = null;
      if (error) reject(error);
      else resolve();
    }
    signal.addEventListener("abort", abort, { once: true });
    clip.onloadeddata = () => end();
    clip.onerror = () =>
      end(Error("Choose a browser-playable video, such as an H.264 MP4."));
    clip.playsInline = true;
    clip.preload = "auto";
    clip.muted = true;
    clip.src = url;
  });
}

export async function renderVisitorVideo(
  lines: string[],
  onProgress: (fraction: number) => void,
  signal: AbortSignal,
  file?: File,
): Promise<Blob> {
  signal.throwIfAborted();
  if (
    typeof MediaRecorder === "undefined" ||
    !HTMLCanvasElement.prototype.captureStream
  )
    throw Error(
      "Local video export requires a browser with MediaRecorder and canvas capture.",
    );
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d", { alpha: false });
  if (!ctx) throw Error("Canvas rendering unavailable.");
  const cards = lines
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line, i) => typography(ctx, line, i === 0));
  if (!cards.length || cards.length > 10)
    throw Error("Use one to ten lines for your video.");
  const clip = file ? document.createElement("video") : undefined;
  const url = file ? URL.createObjectURL(file) : undefined;
  let stream: MediaStream | undefined;
  let source: MediaStream | undefined;
  let audio: AudioContext | undefined;
  try {
    if (clip && url) {
      if (!("captureStream" in clip)) {
        audio = new AudioContext();
        void audio.resume().catch(() => {});
      }
      await loadClip(clip, url, signal);
      if (
        !Number.isFinite(clip.duration) ||
        clip.duration <= 0 ||
        !clip.videoWidth
      )
        throw Error("This video has no usable duration or frames.");
    }
    signal.throwIfAborted();
    const duration = clip
      ? Math.min(20, clip.duration)
      : Math.max(10, Math.min(20, cards.length * 3.25));
    draw(ctx, cards, 0, duration, clip);
    stream = canvas.captureStream(30);
    if (clip) {
      if (audio) {
        if (audio.state !== "running")
          throw Error("Enable audio playback and retry the export.");
        const destination = audio.createMediaStreamDestination();
        audio.createMediaElementSource(clip).connect(destination);
        clip.muted = false;
        source = destination.stream;
      } else {
        source = (
          clip as HTMLVideoElement & { captureStream: () => MediaStream }
        ).captureStream();
      }
      for (const track of source.getAudioTracks()) stream.addTrack(track);
    }
    const mimeType = [
      "video/mp4;codecs=avc1.42E01F" +
        (stream.getAudioTracks().length ? ",mp4a.40.2" : ""),
      "video/webm;codecs=vp8,opus",
      "video/webm",
      "video/mp4",
    ].find((t) => MediaRecorder.isTypeSupported(t));
    if (!mimeType) throw Error("No supported video encoder in this browser.");
    const recorder = new MediaRecorder(stream, {
      mimeType,
      videoBitsPerSecond: 3500000,
    });
    return await new Promise<Blob>((resolve, reject) => {
      const chunks: Blob[] = [];
      let frame = 0,
        started = 0;
      const abort = () => finish(signal.reason);
      const hidden = () => {
        if (document.hidden)
          finish(Error("Keep this tab visible and retry the export."));
      };
      function finish(error?: unknown) {
        cancelAnimationFrame(frame);
        document.removeEventListener("visibilitychange", hidden);
        signal.removeEventListener("abort", abort);
        if (clip) clip.pause();
        if (error) reject(error);
        if (recorder.state !== "inactive") recorder.stop();
      }
      const paint = () => {
        try {
          const time = clip
            ? clip.currentTime
            : (performance.now() - started) / 1000;
          draw(ctx, cards, time, duration, clip);
          onProgress(clamp(time / duration));
          if (time >= duration || clip?.ended) return finish();
          if (performance.now() - started > duration * 1000 + 15000)
            throw Error("Source playback stalled.");
          frame = requestAnimationFrame(paint);
        } catch (error) {
          finish(error);
        }
      };
      recorder.ondataavailable = (e) => {
        if (e.data.size) chunks.push(e.data);
      };
      recorder.onerror = () => finish(Error("The video encoder failed."));
      recorder.onstop = () => {
        if (!chunks.length) return reject(Error("No frames recorded."));
        resolve(new Blob(chunks, { type: mimeType.split(";")[0] }));
      };
      signal.addEventListener("abort", abort, { once: true });
      document.addEventListener("visibilitychange", hidden);
      try {
        if (document.hidden) return hidden();
        recorder.start();
        if (clip) void clip.play().catch(finish);
        started = performance.now();
        paint();
      } catch (error) {
        finish(error);
      }
    });
  } finally {
    clip?.pause();
    if (clip) {
      clip.removeAttribute("src");
      clip.load();
    }
    if (url) URL.revokeObjectURL(url);
    for (const media of [stream, source])
      media?.getTracks().forEach((t) => t.stop());
    if (audio) void audio.close();
  }
}

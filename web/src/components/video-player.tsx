import {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { Download, Play, X } from "lucide-react";
import "./video-player.css";

type Video = { src: string; title: string };
const Watch = createContext<(video: Video) => void>(() => {});

// Keep playback outside the transformed canvas. A task changing state or
// leaving the visible queue rows should never interrupt playback.
export function VideoProvider({ children }: { children: ReactNode }) {
  const [active, watch] = useState<Video>();
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (active) dialog.current?.showModal();
  }, [active]);
  return (
    <Watch.Provider value={watch}>
      {children}
      {active && (
        <dialog
          className="watch-dialog"
          ref={dialog}
          aria-label={active.title}
          onKeyDown={(e) => e.stopPropagation()}
          onClose={() => watch(undefined)}
          onClick={(e) => {
            if (e.target === e.currentTarget) e.currentTarget.close();
          }}
        >
          <div className="watch-heading">
            <strong title={active.title}>{active.title}</strong>
            <a
              href={active.src}
              download
              aria-label="Download video"
              title="Download video"
            >
              <Download size={18} />
            </a>
            <button
              onClick={() => dialog.current?.close()}
              aria-label="Close video"
            >
              <X />
            </button>
          </div>
          <VideoPlayer {...active} autoPlay />
        </dialog>
      )}
    </Watch.Provider>
  );
}

export function WatchButton({
  src,
  title,
  compact,
}: Video & { compact?: boolean }) {
  const watch = useContext(Watch);
  return (
    <button
      className={
        "watch-button nodrag nopan nowheel" + (compact ? " compact" : "")
      }
      title={"Play " + title}
      aria-label={"Play " + title}
      onClick={(e) => {
        e.stopPropagation();
        watch({ src, title });
      }}
      onDoubleClick={(e) => e.stopPropagation()}
    >
      <Play fill="currentColor" /> {compact ? "Play" : "Play video"}
    </button>
  );
}

export function VideoPlayer({
  src,
  title,
  autoPlay = false,
}: Video & { autoPlay?: boolean }) {
  const [failed, fail] = useState(false);
  const player = useRef<HTMLVideoElement>(null);
  return (
    <div className="factory-video" onKeyDown={(e) => e.stopPropagation()}>
      <video
        key={src}
        ref={player}
        src={src}
        controls
        playsInline
        autoPlay={autoPlay}
        aria-label={title}
        preload={autoPlay ? "auto" : "metadata"}
        onPlay={(e) => {
          for (const other of document.querySelectorAll<HTMLVideoElement>(
            ".factory-video video",
          ))
            if (other !== e.currentTarget && !other.paused) other.pause();
        }}
        onError={() => fail(true)}
        onLoadedMetadata={() => fail(false)}
      />
      {failed && (
        <div role="status">
          Unable to play this video.
          <button
            onClick={() => {
              fail(false);
              player.current?.load();
            }}
          >
            Retry
          </button>
          <a href={src} download>
            Download
          </a>
        </div>
      )}
    </div>
  );
}

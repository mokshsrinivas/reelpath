"use client";

import { posterUrl } from "@/lib/images";
import { usePlayer, usePlaying } from "@/lib/player";
import type { TitleSummary } from "@/lib/types";

const PlayIcon = ({ className }: { className: string }) => (
  <svg aria-hidden viewBox="0 0 16 16" className={className} fill="currentColor">
    <path d="M5 3.2v9.6c0 .5.5.8.9.5l7.4-4.8a.6.6 0 0 0 0-1L5.9 2.7c-.4-.3-.9 0-.9.5Z" />
  </svg>
);
const PauseIcon = ({ className }: { className: string }) => (
  <svg aria-hidden viewBox="0 0 16 16" className={className} fill="currentColor">
    <rect x="4" y="3" width="3" height="10" rx="0.8" />
    <rect x="9" y="3" width="3" height="10" rx="0.8" />
  </svg>
);

/** Progress ring around a round play button. */
function Ring({ progress, size }: { progress: number; size: number }) {
  const r = size / 2 - 1.5;
  const c = 2 * Math.PI * r;
  return (
    <svg aria-hidden className="pointer-events-none absolute inset-0 -rotate-90" viewBox={`0 0 ${size} ${size}`}>
      <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="currentColor" strokeOpacity={0.15} strokeWidth={2} />
      <circle
        cx={size / 2}
        cy={size / 2}
        r={r}
        fill="none"
        stroke="currentColor"
        strokeWidth={2}
        strokeDasharray={c}
        strokeDashoffset={c * (1 - progress)}
        strokeLinecap="round"
      />
    </svg>
  );
}

/**
 * Play / pause a song's 30-second preview.
 * "pill": labeled button (side panel, end screen). "round": icon with a progress ring (lists).
 */
export function PlayButton({
  song,
  variant = "pill",
  size = 36,
  className = "",
}: {
  song: TitleSummary & { song?: { hasPreview: boolean } };
  variant?: "pill" | "round";
  size?: number;
  className?: string;
}) {
  const { active, playing, loading, error, progress } = usePlaying(song.key);
  const toggle = () => usePlayer.getState().toggle(song);
  if (song.song && !song.song.hasPreview) {
    return <span className="text-xs text-muted">No preview available</span>;
  }
  const label = playing ? "Pause preview" : `Play 30-second preview of ${song.title}`;

  if (variant === "round") {
    return (
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          toggle();
        }}
        aria-label={label}
        title={error && active ? "Preview unavailable" : label}
        className={`relative grid shrink-0 place-items-center rounded-full bg-surface-2/90 text-foreground transition hover:bg-accent hover:text-white ${
          active ? "text-accent-2" : ""
        } ${className}`}
        style={{ width: size, height: size }}
      >
        {active && <Ring progress={progress} size={size} />}
        {loading ? (
          <span className="size-3.5 animate-spin rounded-full border-2 border-current/30 border-t-current" />
        ) : playing ? (
          <PauseIcon className="size-3.5" />
        ) : (
          <PlayIcon className="size-3.5 translate-x-px" />
        )}
      </button>
    );
  }

  return (
    <button
      type="button"
      onClick={toggle}
      aria-label={label}
      className={`relative inline-flex items-center gap-1.5 overflow-hidden rounded-full border px-3 py-1 text-xs transition ${
        active ? "border-accent-2/60 text-accent-2" : "border-border text-foreground hover:border-accent/60"
      } ${className}`}
    >
      {active && (
        <span aria-hidden className="absolute inset-y-0 left-0 bg-accent-2/15" style={{ width: `${Math.round(progress * 100)}%` }} />
      )}
      <span className="relative flex items-center gap-1.5">
        {loading ? (
          <span className="size-3 animate-spin rounded-full border-2 border-current/30 border-t-current" />
        ) : playing ? (
          <PauseIcon className="size-3" />
        ) : (
          <PlayIcon className="size-3" />
        )}
        {error && active ? "Preview unavailable" : playing ? "Pause" : active ? "Resume" : "Play preview"}
      </span>
    </button>
  );
}

/** Floating "now playing" pill, bottom-left, while a preview is loaded. */
export function NowPlaying() {
  const current = usePlayer((s) => s.current);
  const status = usePlayer((s) => s.status);
  const progress = usePlayer((s) => s.progress);
  if (!current) return null;
  const cover = posterUrl(current.posterPath, "w92");
  return (
    <div
      role="status"
      className="fixed bottom-4 left-4 z-40 flex max-w-[calc(100vw-2rem)] animate-[rise_200ms_ease-out] items-center gap-3 overflow-hidden rounded-full border border-border bg-surface/95 py-1.5 pr-2 pl-1.5 shadow-2xl shadow-black/50 backdrop-blur"
    >
      {cover && <img src={cover} alt="" className={`size-8 rounded-full object-cover ${status === "playing" ? "animate-[spin_8s_linear_infinite]" : ""}`} />}
      <div className="min-w-0 max-w-[14rem] text-xs leading-tight">
        <p className="truncate font-medium text-foreground">{current.title}</p>
        <p className="truncate text-muted">{status === "error" ? "Preview unavailable" : (current.subtitle ?? "Preview")}</p>
      </div>
      <PlayButton song={current as TitleSummary} variant="round" size={30} />
      <button
        type="button"
        onClick={() => usePlayer.getState().stop()}
        aria-label="Stop preview"
        className="grid size-7 place-items-center rounded-full text-muted hover:bg-surface-2 hover:text-foreground"
      >
        <svg viewBox="0 0 16 16" className="size-3.5" fill="none" stroke="currentColor" strokeWidth={1.75}>
          <path d="m4 4 8 8M12 4l-8 8" strokeLinecap="round" />
        </svg>
      </button>
      <span aria-hidden className="absolute bottom-0 left-0 h-0.5 bg-accent-2/70" style={{ width: `${Math.round(progress * 100)}%` }} />
    </div>
  );
}

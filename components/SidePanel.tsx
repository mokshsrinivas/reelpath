"use client";

import { posterUrl } from "@/lib/images";
import type { ScoredTitle, Title } from "@/lib/types";
import { MediaBadge } from "./MediaBadge";
import { PlayButton } from "./Player";
import { PlaylistCover } from "./PlaylistCover";
import { SongDetails } from "./SongDetails";
import { scoreColor } from "@/lib/score-color";
import { TitleDetails } from "./TitleDetails";
import { TrailerButton } from "./Trailer";
import { SaveButton } from "./Watchlist";

export function SidePanel({
  title,
  isCenter,
  onClose,
  onDeeper,
  onWatch,
  onDislike,
  playlist,
}: {
  title: Title | ScoredTitle;
  isCenter: boolean;
  /** Set when the center is a starting playlist: show its songs instead of one title. */
  playlist?: Title[];
  onClose: () => void;
  onDeeper: () => void;
  onWatch: () => void;
  /** "Not for me": hide this title and steer away from it. */
  onDislike?: () => void;
}) {
  if (playlist) return <PlaylistPanel songs={playlist} summary={title} onClose={onClose} />;
  const scored = "score" in title ? title : null;
  const poster = posterUrl(title.posterPath, "w342");
  const song = title.mediaType === "song";

  return (
    <aside
      className="absolute inset-x-0 bottom-0 z-20 max-h-[70%] overflow-y-auto rounded-t-3xl border border-border bg-surface/95 p-5 shadow-2xl shadow-black/60 backdrop-blur-xl
                 md:inset-y-4 md:right-4 md:left-auto md:max-h-none md:w-[23rem] md:rounded-3xl"
    >
      <button
        type="button"
        onClick={onClose}
        aria-label="Close details"
        className="absolute top-3 right-3 grid size-8 place-items-center rounded-full text-muted hover:bg-surface-2 hover:text-foreground"
      >
        <svg viewBox="0 0 16 16" className="size-4" fill="none" stroke="currentColor" strokeWidth={1.75}>
          <path d="m4 4 8 8M12 4l-8 8" strokeLinecap="round" />
        </svg>
      </button>

      <div className="flex gap-4">
        {poster && (
          <img
            src={poster}
            alt=""
            className={`${song ? "size-24 object-cover" : "w-24"} shrink-0 self-start rounded-xl ring-1 ring-white/10`}
          />
        )}
        <div className="min-w-0 flex-1 pr-6">
          <div className="flex items-center gap-2 text-xs text-muted">
            <MediaBadge type={title.mediaType} />
            {title.year && <span>{title.year}</span>}
            {scored?.wildcard && (
              <span className="rounded-full border border-dashed border-accent-2/70 px-1.5 py-px text-[10px] font-semibold tracking-wider text-accent-2 uppercase">
                Wildcard
              </span>
            )}
          </div>
          <h2 className="mt-1 text-xl leading-tight font-semibold tracking-tight">{title.title}</h2>
          {song && title.subtitle && <p className="text-sm text-muted">{title.subtitle}</p>}
          {scored ? (
            <div className="mt-2">
              <div className="flex items-baseline gap-1">
                <span className="text-2xl font-semibold tabular-nums" style={{ color: scoreColor(scored.score) }}>
                  {scored.score}
                </span>
                <span className="text-xs text-muted">/ 100 match</span>
              </div>
              <div className="mt-1 space-y-1 text-[11px] text-muted">
                <Bar label={song ? "Sound match" : "Taste match"} value={scored.components.similarity} />
                <Bar label={song ? "Deezer agreement" : "TMDB agreement"} value={scored.components.tmdb} />
                <Bar label={song ? "Popularity" : "Quality"} value={scored.components.quality} />
                {scored.components.llm != null && (
                  <div className="flex items-center gap-2" title="Gemini's adjustment after reading your whole path and what you said you like (−10 to +10).">
                    <span className="w-28 shrink-0">Gemini rerank</span>
                    <span
                      className={`tabular-nums ${
                        scored.components.llm > 0 ? "text-accent-2" : scored.components.llm < 0 ? "text-red-300/80" : ""
                      }`}
                    >
                      {scored.components.llm > 0 ? "+" : scored.components.llm < 0 ? "−" : "±"}
                      {Math.abs(scored.components.llm)}
                    </span>
                  </div>
                )}
              </div>
            </div>
          ) : (
            isCenter && <p className="mt-2 text-xs text-accent">Your current pick</p>
          )}
        </div>
      </div>

      {scored?.reason && <p className="mt-4 text-sm text-foreground/90">“{scored.reason}”</p>}

      <div className="mt-3 flex flex-wrap items-center gap-1.5">
        {song ? <PlayButton song={title} /> : <TrailerButton titleKey={title.key} title={title.title} trailer={title.trailer} />}
        <SaveButton title={title} />
        {!isCenter && onDislike && (
          <button
          type="button"
          onClick={onDislike}
          title="Hide this title and steer recommendations away from what makes it different"
          className="inline-flex items-center gap-1.5 rounded-full border border-border px-3 py-1 text-xs text-muted transition hover:border-red-300/50 hover:text-red-200"
        >
          <svg aria-hidden viewBox="0 0 16 16" className="size-3.5" fill="none" stroke="currentColor" strokeWidth={1.5}>
            <path d="M5 9.5V3.2c0-.4.3-.7.7-.7h5.1c.5 0 .9.3 1 .8l1 4.6c.1.6-.3 1.1-.9 1.1H9.3l.5 2.6c.1.6-.3 1.2-.9 1.2-.3 0-.5-.1-.6-.4L5 9.5Zm0 0H3.2a.7.7 0 0 1-.7-.7V3.2c0-.4.3-.7.7-.7H5" strokeLinejoin="round" />
          </svg>
          Not for me
        </button>
        )}
      </div>

      <div className="mt-4">
        {song ? <SongDetails t={title} compact /> : <TitleDetails t={title} compact />}
      </div>

      <div className="sticky -bottom-5 -mx-5 mt-5 flex gap-2 bg-gradient-to-t from-surface via-surface/95 to-transparent px-5 pt-4 pb-5">
        {!isCenter && (
          <button
            type="button"
            onClick={onDeeper}
            className="flex-1 rounded-xl bg-accent px-4 py-2.5 text-sm font-medium text-white shadow-lg shadow-accent/25 transition hover:brightness-110"
          >
            Go deeper
          </button>
        )}
        <button
          type="button"
          onClick={onWatch}
          className="flex-1 rounded-xl border border-border bg-surface-2 px-4 py-2.5 text-sm font-medium transition hover:border-accent-2/60 hover:text-accent-2"
        >
          {song ? "Listen to this" : "Watch this"}
        </button>
      </div>
    </aside>
  );
}

/** The center of a playlist round: its songs (playable) and what they share. */
function PlaylistPanel({ songs, summary, onClose }: { songs: Title[]; summary: Title; onClose: () => void }) {
  return (
    <aside
      className="absolute inset-x-0 bottom-0 z-20 max-h-[70%] overflow-y-auto rounded-t-3xl border border-border bg-surface/95 p-5 shadow-2xl shadow-black/60 backdrop-blur-xl
                 md:inset-y-4 md:right-4 md:left-auto md:max-h-none md:w-[23rem] md:rounded-3xl"
    >
      <button
        type="button"
        onClick={onClose}
        aria-label="Close details"
        className="absolute top-3 right-3 grid size-8 place-items-center rounded-full text-muted hover:bg-surface-2 hover:text-foreground"
      >
        <svg viewBox="0 0 16 16" className="size-4" fill="none" stroke="currentColor" strokeWidth={1.75}>
          <path d="m4 4 8 8M12 4l-8 8" strokeLinecap="round" />
        </svg>
      </button>
      <div className="flex items-center gap-4 pr-6">
        <PlaylistCover songs={songs} />
        <div className="min-w-0">
          <p className="text-xs text-accent">Your starting point</p>
          <h2 className="text-xl leading-tight font-semibold tracking-tight">Your playlist</h2>
          <p className="text-sm text-muted">{songs.length} songs</p>
        </div>
      </div>
      {summary.keywords.length > 0 && (
        <div className="mt-4">
          <p className="mb-1.5 text-xs text-muted">Moods across the playlist</p>
          <div className="flex flex-wrap gap-1.5">
            {summary.keywords.slice(0, 10).map((m) => (
              <span key={m} className="rounded-full bg-accent/15 px-2.5 py-0.5 text-xs text-foreground/90">
                {m}
              </span>
            ))}
          </div>
        </div>
      )}
      <ul className="mt-4 space-y-1">
        {songs.map((s) => {
          const src = posterUrl(s.posterPath, "w92");
          return (
            <li key={s.key} className="flex items-center gap-3 rounded-xl px-1 py-1.5">
              {src ? <img src={src} alt="" className="size-10 shrink-0 rounded-md object-cover" /> : <span className="size-10 rounded-md bg-surface-2" />}
              <div className="min-w-0 flex-1 text-sm leading-tight">
                <p className="truncate">{s.title}</p>
                <p className="truncate text-xs text-muted">
                  {s.subtitle}
                  {s.song?.analysis ? ` · ${s.song.analysis.moods.slice(0, 2).join(", ")}` : ""}
                </p>
              </div>
              <PlayButton song={s} variant="round" size={30} />
            </li>
          );
        })}
      </ul>
      <p className="mt-4 text-xs text-muted">Every song here counts equally. Pick a song around it to go deeper.</p>
    </aside>
  );
}

function Bar({ label, value }: { label: string; value: number }) {
  return (
    <div className="flex items-center gap-2">
      <span className="w-28 shrink-0">{label}</span>
      <span className="h-1 flex-1 overflow-hidden rounded-full bg-surface-2">
        <span className="block h-full rounded-full bg-accent/70" style={{ width: `${Math.round(value * 100)}%` }} />
      </span>
    </div>
  );
}

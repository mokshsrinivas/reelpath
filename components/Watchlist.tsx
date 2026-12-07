"use client";

import { useEffect } from "react";
import { posterUrl } from "@/lib/images";
import { useSession } from "@/lib/store";
import type { TitleSummary } from "@/lib/types";
import { useWatchlist } from "@/lib/watchlist";
import { MediaBadge } from "./MediaBadge";
import { PlayButton } from "./Player";
import { TrailerButton } from "./Trailer";

const BookmarkIcon = ({ filled }: { filled: boolean }) => (
  <svg aria-hidden viewBox="0 0 16 16" className="size-3.5" fill={filled ? "currentColor" : "none"} stroke="currentColor" strokeWidth={1.5}>
    <path d="M4 2.5h8v11l-4-2.8-4 2.8v-11Z" strokeLinejoin="round" />
  </svg>
);

/** Add/remove one title. */
export function SaveButton({ title }: { title: TitleSummary & { reason?: string } }) {
  const saved = useWatchlist((s) => s.items.some((i) => i.title.key === title.key));
  return (
    <button
      type="button"
      aria-pressed={saved}
      onClick={() => useWatchlist.getState().toggle(title)}
      className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs transition ${
        saved ? "border-accent-2/60 bg-accent-2/10 text-accent-2" : "border-border text-muted hover:border-accent/60 hover:text-foreground"
      }`}
    >
      <BookmarkIcon filled={saved} />
      {title.mediaType === "song" ? (saved ? "Saved" : "Save") : saved ? "On watchlist" : "Watchlist"}
    </button>
  );
}

/** Header button that opens the drawer. */
export function WatchlistNavButton() {
  const count = useWatchlist((s) => s.items.length);
  return (
    <button
      type="button"
      onClick={() => useWatchlist.getState().setOpen(true)}
      aria-label={`Watchlist (${count})`}
      title="Your watchlist"
      className="flex shrink-0 items-center gap-1.5 rounded-full px-2.5 py-1.5 text-xs text-muted transition hover:bg-surface-2 hover:text-foreground sm:px-3"
    >
      <BookmarkIcon filled={count > 0} />
      <span className="hidden sm:inline">Watchlist</span>
      {count > 0 && <span className="tabular-nums text-foreground">{count}</span>}
    </button>
  );
}

/** Slide-over list of saved titles. Persisted in localStorage, so it outlives sessions. */
export function WatchlistDrawer() {
  const open = useWatchlist((s) => s.open);
  const items = useWatchlist((s) => s.items);
  const { setOpen, remove } = useWatchlist.getState();

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, setOpen]);

  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 animate-[fade-in_150ms_ease-out] bg-black/50 backdrop-blur-[2px]" onClick={() => setOpen(false)}>
      <aside
        role="dialog"
        aria-modal="true"
        aria-label="Watchlist"
        onClick={(e) => e.stopPropagation()}
        className="absolute inset-y-0 right-0 flex w-full max-w-md flex-col border-l border-border bg-surface shadow-2xl"
      >
        <div className="flex items-center justify-between border-b border-border px-5 py-4">
          <div>
            <h2 className="text-lg font-semibold">Watchlist</h2>
            <p className="text-xs text-muted">
              {items.length === 0 ? "Saved on this device." : `${items.length} saved on this device`}
            </p>
          </div>
          <button
            type="button"
            onClick={() => setOpen(false)}
            aria-label="Close watchlist"
            className="grid size-8 place-items-center rounded-full text-muted hover:bg-surface-2 hover:text-foreground"
          >
            <svg viewBox="0 0 16 16" className="size-4" fill="none" stroke="currentColor" strokeWidth={1.75}>
              <path d="m4 4 8 8M12 4l-8 8" strokeLinecap="round" />
            </svg>
          </button>
        </div>

        {items.length === 0 ? (
          <div className="grid flex-1 place-items-center p-8 text-center text-sm text-muted">
            <p>
              Nothing saved yet. Click a title in the network and hit <span className="text-foreground">Watchlist</span>{" "}
              (or <span className="text-foreground">Save</span> for songs) to keep it for later.
            </p>
          </div>
        ) : (
          <ul className="flex-1 divide-y divide-border/60 overflow-y-auto">
            {items.map(({ title: t, reason, addedAt }) => {
              const src = posterUrl(t.posterPath, "w185");
              const song = t.mediaType === "song";
              return (
                <li key={t.key} className="flex gap-3 px-5 py-3.5">
                  {src ? (
                    <img
                      src={src}
                      alt=""
                      className={`${song ? "size-16" : "h-24 w-16"} shrink-0 rounded-lg object-cover ring-1 ring-white/10`}
                    />
                  ) : (
                    <div className={`${song ? "size-16" : "h-24 w-16"} shrink-0 rounded-lg bg-surface-2`} />
                  )}
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 text-[11px] text-muted">
                      <MediaBadge type={t.mediaType} />
                      {t.year && <span>{t.year}</span>}
                      <span title={new Date(addedAt).toLocaleString()}>· saved {relativeDays(addedAt)}</span>
                    </div>
                    <p className="mt-0.5 truncate font-medium">
                      {t.title}
                      {t.subtitle && <span className="font-normal text-muted"> · {t.subtitle}</span>}
                    </p>
                    {reason && <p className="mt-0.5 line-clamp-2 text-xs text-muted">“{reason}”</p>}
                    <div className="mt-2 flex flex-wrap items-center gap-1">
                      {song ? (
                        <PlayButton song={t} variant="round" size={26} />
                      ) : (
                        <TrailerButton titleKey={t.key} title={t.title} size="sm" />
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          useSession.getState().start(t);
                          setOpen(false);
                        }}
                        className="rounded-md px-2 py-0.5 text-[11px] text-accent hover:bg-border"
                      >
                        Explore from here
                      </button>
                      <button
                        type="button"
                        onClick={() => remove(t.key)}
                        className="rounded-md px-2 py-0.5 text-[11px] text-muted hover:bg-border hover:text-foreground"
                      >
                        Remove
                      </button>
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </aside>
    </div>
  );
}

function relativeDays(ts: number): string {
  const days = Math.floor((Date.now() - ts) / 86_400_000);
  return days <= 0 ? "today" : days === 1 ? "yesterday" : `${days} days ago`;
}

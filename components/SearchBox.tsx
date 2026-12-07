"use client";

import { useEffect, useId, useRef, useState } from "react";
import { SEARCH_MIN_CHARS } from "@/lib/config";
import { posterUrl } from "@/lib/images";
import type { Kind, TitleSummary } from "@/lib/types";
import { MediaBadge } from "./MediaBadge";
import { PlayButton } from "./Player";

const DEBOUNCE_MS = 250;

type Status = "idle" | "loading" | "done" | "error";

export function SearchBox({
  onSelect,
  autoFocus,
  kind = "screen",
  onAdd,
  added,
}: {
  onSelect: (t: TitleSummary) => void;
  autoFocus?: boolean;
  kind?: Kind;
  /** Songs: "+" on each result adds it to the playlist being built. */
  onAdd?: (t: TitleSummary) => void;
  added?: Set<string>;
}) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<TitleSummary[]>([]);
  const [status, setStatus] = useState<Status>("idle");
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const listId = useId();
  const wrapperRef = useRef<HTMLDivElement>(null);

  // Debounced fetch; aborts stale requests so out-of-order responses never win.
  useEffect(() => {
    const q = query.trim();
    if (q.length < SEARCH_MIN_CHARS) return;
    const ctrl = new AbortController();
    const timer = setTimeout(async () => {
      setStatus("loading");
      try {
        const res = await fetch(`/api/search?q=${encodeURIComponent(q)}&kind=${kind}`, { signal: ctrl.signal });
        const body = (await res.json()) as { results?: TitleSummary[]; error?: string };
        if (!res.ok) throw new Error(body.error ?? "Search failed");
        setResults(body.results ?? []);
        setActive(0);
        setError(null);
        setStatus("done");
      } catch (e) {
        if (ctrl.signal.aborted) return;
        setError(e instanceof Error ? e.message : "Search failed");
        setStatus("error");
      }
    }, DEBOUNCE_MS);
    return () => {
      clearTimeout(timer);
      ctrl.abort();
    };
  }, [query, kind]);

  // Close on outside click.
  useEffect(() => {
    function onDown(e: MouseEvent) {
      if (!wrapperRef.current?.contains(e.target as Node)) setOpen(false);
    }
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, []);

  function choose(t: TitleSummary) {
    setOpen(false);
    setQuery(t.title);
    onSelect(t);
  }

  function onKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (!open || results.length === 0) return;
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActive((i) => (i + 1) % results.length);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActive((i) => (i - 1 + results.length) % results.length);
    } else if (e.key === "Enter") {
      e.preventDefault();
      choose(results[active]);
    } else if (e.key === "Escape") {
      setOpen(false);
    }
  }

  const tooShort = query.trim().length < SEARCH_MIN_CHARS;
  const showPanel = open && !tooShort;

  return (
    <div ref={wrapperRef} className="relative w-full">
      <div className="flex items-center gap-3 rounded-2xl border border-border bg-surface/80 px-4 py-3.5 shadow-2xl shadow-black/40 backdrop-blur focus-within:border-accent/60 focus-within:ring-4 focus-within:ring-accent/10">
        <svg aria-hidden viewBox="0 0 24 24" className="size-5 shrink-0 text-muted" fill="none" stroke="currentColor" strokeWidth={2}>
          <circle cx="11" cy="11" r="7" />
          <path d="m20 20-3.5-3.5" strokeLinecap="round" />
        </svg>
        <input
          role="combobox"
          aria-expanded={showPanel}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={showPanel && results[active] ? `${listId}-${active}` : undefined}
          autoFocus={autoFocus}
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setOpen(true);
          }}
          onFocus={() => setOpen(true)}
          onKeyDown={onKeyDown}
          placeholder={kind === "song" ? "Start with a song you love…" : "Start with a movie or show you love…"}
          className="w-full bg-transparent text-base text-foreground placeholder:text-muted/70 outline-none"
          spellCheck={false}
        />
        {status === "loading" && !tooShort && (
          <span className="size-4 shrink-0 animate-spin rounded-full border-2 border-muted/40 border-t-accent" />
        )}
      </div>

      {showPanel && (
        <div className="absolute z-20 mt-2 w-full overflow-hidden rounded-2xl border border-border bg-surface/95 shadow-2xl shadow-black/60 backdrop-blur">
          {status === "error" && <p className="px-4 py-3 text-sm text-red-300">{error}</p>}
          {status === "done" && results.length === 0 && (
            <p className="px-4 py-3 text-sm text-muted">
              No {kind === "song" ? "songs with a preview" : "movies or shows"} match “{query.trim()}”.
            </p>
          )}
          {status === "loading" && results.length === 0 && <SkeletonRows />}
          {results.length > 0 && status !== "error" && (
            <ul id={listId} role="listbox" className="max-h-[26rem] overflow-y-auto py-1">
              {results.map((t, i) => (
                <li
                  key={t.key}
                  id={`${listId}-${i}`}
                  role="option"
                  aria-selected={i === active}
                  onMouseEnter={() => setActive(i)}
                  onMouseDown={(e) => {
                    e.preventDefault();
                    choose(t);
                  }}
                  className={`flex cursor-pointer items-center gap-3 px-3 py-2 ${i === active ? "bg-surface-2" : ""}`}
                >
                  <Thumb path={t.posterPath} alt={t.title} square={t.mediaType === "song"} />
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm font-medium text-foreground">{t.title}</div>
                    <div className="mt-0.5 flex items-center gap-2 text-xs text-muted">
                      <MediaBadge type={t.mediaType} />
                      {t.subtitle && <span className="truncate">{t.subtitle}</span>}
                      {t.year && <span>{t.year}</span>}
                      {t.voteCount > 0 && <span>★ {t.voteAverage.toFixed(1)}</span>}
                    </div>
                  </div>
                  {t.mediaType === "song" && (
                    // Preview / add before picking; mousedown is stopped so the row isn't chosen.
                    <span onMouseDown={(e) => e.stopPropagation()} className="flex shrink-0 items-center gap-1.5">
                      <PlayButton song={t} variant="round" size={32} />
                      {onAdd && <AddButton on={!!added?.has(t.key)} title={t.title} onClick={() => onAdd(t)} />}
                    </span>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}

function AddButton({ on, title, onClick }: { on: boolean; title: string; onClick: () => void }) {
  return (
    <button
      type="button"
      disabled={on}
      onClick={(e) => {
        e.stopPropagation();
        onClick();
      }}
      aria-label={on ? `${title} is in your playlist` : `Add ${title} to your playlist`}
      title={on ? "In your playlist" : "Add to playlist"}
      className={`grid size-8 shrink-0 place-items-center rounded-full transition ${
        on ? "bg-accent-2/15 text-accent-2" : "bg-surface-2/90 text-foreground hover:bg-accent hover:text-white"
      }`}
    >
      <svg aria-hidden viewBox="0 0 16 16" className="size-3.5" fill="none" stroke="currentColor" strokeWidth={2}>
        {on ? <path d="m3.5 8.5 3 3 6-7" strokeLinecap="round" strokeLinejoin="round" /> : <path d="M8 3v10M3 8h10" strokeLinecap="round" />}
      </svg>
    </button>
  );
}

function Thumb({ path, alt, square = false }: { path: string | null; alt: string; square?: boolean }) {
  const src = posterUrl(path, "w92");
  const size = square ? "size-12" : "h-14 w-10";
  return src ? (
    <img src={src} alt={alt} loading="lazy" className={`${size} shrink-0 rounded-md object-cover ring-1 ring-white/10`} />
  ) : (
    <div className={`grid ${size} shrink-0 place-items-center rounded-md bg-surface-2 text-[10px] text-muted ring-1 ring-white/10`}>
      N/A
    </div>
  );
}

function SkeletonRows() {
  return (
    <ul className="py-1">
      {Array.from({ length: 4 }).map((_, i) => (
        <li key={i} className="flex items-center gap-3 px-3 py-2">
          <div className="h-14 w-10 animate-pulse rounded-md bg-surface-2" />
          <div className="flex-1 space-y-2">
            <div className="h-3 w-2/3 animate-pulse rounded bg-surface-2" />
            <div className="h-2.5 w-1/3 animate-pulse rounded bg-surface-2" />
          </div>
        </li>
      ))}
    </ul>
  );
}

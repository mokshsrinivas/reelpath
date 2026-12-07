"use client";

import { useEffect, useState } from "react";
import type { Title, TitleKey, Trailer } from "@/lib/types";

/**
 * "Watch trailer" button + modal player. Pass `trailer` when known; when it's
 * undefined (e.g. a watchlist item or an older saved round) it is looked up on click.
 */
export function TrailerButton({
  titleKey,
  title,
  trailer,
  size = "md",
}: {
  titleKey: TitleKey;
  title: string;
  trailer?: Trailer | null;
  size?: "sm" | "md";
}) {
  const [state, setState] = useState<{ status: "idle" | "loading" | "none" } | { status: "open"; trailer: Trailer }>({
    status: "idle",
  });

  if (trailer === null) return null; // TMDB has no trailer for this title

  const open = async () => {
    if (trailer) return setState({ status: "open", trailer });
    setState({ status: "loading" });
    try {
      const res = await fetch(`/api/title/${encodeURIComponent(titleKey)}`);
      const body = (await res.json()) as { title?: Title };
      const t = body.title?.trailer;
      setState(t ? { status: "open", trailer: t } : { status: "none" });
    } catch {
      setState({ status: "none" });
    }
  };

  const cls =
    size === "sm"
      ? "gap-1 rounded-md px-2 py-0.5 text-[11px]"
      : "gap-1.5 rounded-full border border-border px-3 py-1 text-xs";
  return (
    <>
      <button
        type="button"
        onClick={open}
        disabled={state.status === "loading" || state.status === "none"}
        className={`inline-flex items-center text-muted transition hover:text-foreground disabled:opacity-60 ${cls} ${
          size === "md" ? "hover:border-accent/60" : "hover:bg-border"
        }`}
      >
        <svg aria-hidden viewBox="0 0 16 16" className="size-3.5" fill="currentColor">
          <path d="M5 3.5v9l7.5-4.5L5 3.5Z" />
        </svg>
        {state.status === "loading" ? "Loading…" : state.status === "none" ? "No trailer" : "Trailer"}
      </button>
      {state.status === "open" && (
        <TrailerModal trailer={state.trailer} title={title} onClose={() => setState({ status: "idle" })} />
      )}
    </>
  );
}

export function TrailerModal({ trailer, title, onClose }: { trailer: Trailer; title: string; onClose: () => void }) {
  // Capture phase + stopImmediatePropagation: Escape closes only the trailer, not
  // the drawer or panel it was opened from.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopImmediatePropagation();
      onClose();
    };
    window.addEventListener("keydown", onKey, { capture: true });
    return () => window.removeEventListener("keydown", onKey, { capture: true });
  }, [onClose]);

  // youtube-nocookie: YouTube's privacy-enhanced embed (no cookies until playback).
  const src = `https://www.youtube-nocookie.com/embed/${encodeURIComponent(trailer.youtubeKey)}?autoplay=1&rel=0&modestbranding=1`;
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`${title} trailer`}
      className="fixed inset-0 z-[60] grid animate-[fade-in_150ms_ease-out] place-items-center bg-black/80 p-4 backdrop-blur-sm"
      onClick={onClose}
    >
      <div className="w-full max-w-4xl" onClick={(e) => e.stopPropagation()}>
        <div className="mb-2 flex items-center justify-between gap-3 text-sm">
          <span className="truncate text-foreground">
            {title} <span className="text-muted">· {trailer.name}</span>
          </span>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close trailer"
            className="grid size-8 shrink-0 place-items-center rounded-full text-muted hover:bg-surface-2 hover:text-foreground"
          >
            <svg viewBox="0 0 16 16" className="size-4" fill="none" stroke="currentColor" strokeWidth={1.75}>
              <path d="m4 4 8 8M12 4l-8 8" strokeLinecap="round" />
            </svg>
          </button>
        </div>
        <div className="aspect-video overflow-hidden rounded-2xl bg-black shadow-2xl ring-1 ring-white/10">
          <iframe
            src={src}
            title={`${title}: ${trailer.name}`}
            className="size-full"
            allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
            allowFullScreen
          />
        </div>
      </div>
    </div>
  );
}

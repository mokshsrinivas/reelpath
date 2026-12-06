"use client";

import { backdropUrl, posterUrl } from "@/lib/images";
import type { Title, TitleSummary } from "@/lib/types";
import { MediaBadge } from "./MediaBadge";
import { Providers } from "./TitleDetails";

/** End-of-session card. (Phase 5 adds the "why it fits" explanation and polish.) */
export function WatchThis({ title, path, onRestart }: { title: Title; path: TitleSummary[]; onRestart: () => void }) {
  const poster = posterUrl(title.posterPath, "w500");
  const backdrop = backdropUrl(title.backdropPath, "w1280");

  return (
    <main className="relative flex min-h-0 flex-1 items-center justify-center overflow-y-auto px-5 py-12">
      {backdrop && (
        <img src={backdrop} alt="" className="absolute inset-0 -z-10 size-full object-cover opacity-15 blur-sm" />
      )}
      <div className="flex w-full max-w-3xl flex-col gap-8 sm:flex-row">
        {poster && <img src={poster} alt={title.title} className="mx-auto w-56 shrink-0 self-start rounded-2xl shadow-2xl ring-1 ring-white/10 sm:w-64" />}
        <div className="min-w-0 space-y-4">
          <p className="text-xs font-medium tracking-[0.25em] text-accent-2 uppercase">Watch this</p>
          <div>
            <div className="flex items-center gap-2 text-xs text-muted">
              <MediaBadge type={title.mediaType} />
              {title.year && <span>{title.year}</span>}
            </div>
            <h1 className="mt-1 text-4xl font-semibold tracking-tight">{title.title}</h1>
          </div>
          <p className="text-sm leading-relaxed text-foreground/85">{title.overview}</p>
          {path.length > 0 && (
            <p className="text-xs text-muted">
              Found via {path.map((p) => p.title).join(" → ")}
            </p>
          )}
          <Providers t={title} large />
          <button
            type="button"
            onClick={onRestart}
            className="rounded-xl bg-accent px-5 py-2.5 text-sm font-medium text-white shadow-lg shadow-accent/25 hover:brightness-110"
          >
            Start over
          </button>
        </div>
      </div>
    </main>
  );
}

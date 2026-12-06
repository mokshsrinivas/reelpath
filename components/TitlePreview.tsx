"use client";

import { useEffect, useState } from "react";
import { logoUrl, posterUrl } from "@/lib/images";
import type { Title, TitleSummary } from "@/lib/types";
import { MediaBadge } from "./MediaBadge";

type State = { status: "loading" } | { status: "error"; error: string } | { status: "done"; title: Title };

/** Phase 1 check of the details endpoint. Becomes the side panel in Phase 2. */
export function TitlePreview({ summary }: { summary: TitleSummary }) {
  const [state, setState] = useState<State>({ status: "loading" });

  useEffect(() => {
    // Parent remounts this component per title (key=summary.key), so initial state is "loading".
    const ctrl = new AbortController();
    fetch(`/api/title/${encodeURIComponent(summary.key)}`, { signal: ctrl.signal })
      .then(async (res) => {
        const body = (await res.json()) as { title?: Title; error?: string };
        if (!res.ok || !body.title) throw new Error(body.error ?? "Failed to load title");
        setState({ status: "done", title: body.title });
      })
      .catch((e) => {
        if (!ctrl.signal.aborted) setState({ status: "error", error: e instanceof Error ? e.message : String(e) });
      });
    return () => ctrl.abort();
  }, [summary.key]);

  const poster = posterUrl(summary.posterPath, "w342");

  return (
    <article className="flex flex-col gap-6 rounded-3xl border border-border bg-surface/70 p-5 shadow-2xl shadow-black/40 backdrop-blur sm:flex-row">
      {poster ? (
        <img src={poster} alt={summary.title} className="mx-auto w-40 shrink-0 self-start rounded-xl ring-1 ring-white/10 sm:mx-0" />
      ) : (
        <div className="mx-auto aspect-[2/3] w-40 shrink-0 rounded-xl bg-surface-2 sm:mx-0" />
      )}
      <div className="min-w-0 flex-1 space-y-3">
        <div>
          <div className="flex items-center gap-2 text-xs text-muted">
            <MediaBadge type={summary.mediaType} />
            {summary.year && <span>{summary.year}</span>}
            <span className="font-mono text-[11px] text-muted/70">{summary.key}</span>
          </div>
          <h2 className="mt-1 text-2xl font-semibold tracking-tight">{summary.title}</h2>
        </div>

        {state.status === "loading" && (
          <div className="space-y-2">
            <div className="h-3 w-full animate-pulse rounded bg-surface-2" />
            <div className="h-3 w-5/6 animate-pulse rounded bg-surface-2" />
            <div className="h-3 w-2/3 animate-pulse rounded bg-surface-2" />
          </div>
        )}
        {state.status === "error" && <p className="text-sm text-red-300">{state.error}</p>}
        {state.status === "done" && <Details t={state.title} />}
      </div>
    </article>
  );
}

function Details({ t }: { t: Title }) {
  const facts = [
    t.runtime ? `${t.runtime} min${t.mediaType === "tv" ? " / ep" : ""}` : null,
    t.seasonCount ? `${t.seasonCount} season${t.seasonCount > 1 ? "s" : ""} · ${t.episodeCount} eps` : null,
    t.voteCount ? `★ ${t.voteAverage.toFixed(1)} (${t.voteCount.toLocaleString()})` : null,
    t.originalLanguage ? t.originalLanguage.toUpperCase() : null,
  ].filter(Boolean);
  const streaming = t.providers?.flatrate ?? [];

  return (
    <>
      {t.tagline && <p className="text-sm italic text-muted">{t.tagline}</p>}
      <p className="text-sm leading-relaxed text-foreground/85">{t.overview}</p>
      <div className="flex flex-wrap gap-1.5">
        {t.genres.map((g) => (
          <span key={g} className="rounded-full bg-surface-2 px-2.5 py-0.5 text-xs text-foreground/80">
            {g}
          </span>
        ))}
      </div>
      <p className="text-xs text-muted">{facts.join("  ·  ")}</p>
      <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-xs">
        <dt className="text-muted">{t.mediaType === "movie" ? "Director" : "Created by"}</dt>
        <dd>{t.creators.join(", ") || "n/a"}</dd>
        <dt className="text-muted">Cast</dt>
        <dd>{t.cast.join(", ") || "n/a"}</dd>
        <dt className="text-muted">Keywords</dt>
        <dd className="text-muted">{t.keywords.slice(0, 12).join(", ") || "n/a"}</dd>
      </dl>
      <div>
        <div className="mb-1.5 text-xs text-muted">Streaming in {t.providers?.region ?? "US"}</div>
        {streaming.length ? (
          <div className="flex flex-wrap gap-2">
            {streaming.map((p) => {
              const src = logoUrl(p.logoPath, "w92");
              return src ? (
                <img key={p.id} src={src} alt={p.name} title={p.name} className="size-8 rounded-lg ring-1 ring-white/10" />
              ) : (
                <span key={p.id} className="text-xs">{p.name}</span>
              );
            })}
          </div>
        ) : (
          <p className="text-xs text-muted">Not on a subscription service right now.</p>
        )}
      </div>
    </>
  );
}

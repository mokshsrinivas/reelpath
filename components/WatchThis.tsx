"use client";

import { useEffect, useState } from "react";
import { backdropUrl, posterUrl } from "@/lib/images";
import { scoreColor } from "@/lib/score-color";
import type { Title, TitleSummary } from "@/lib/types";
import type { WhyResult } from "@/lib/why";
import { MediaBadge } from "./MediaBadge";
import { PlayButton } from "./Player";
import { SongDetails } from "./SongDetails";
import { Providers } from "./TitleDetails";
import { TrailerButton } from "./Trailer";
import { SaveButton, WatchlistNavButton } from "./Watchlist";

type Why = { state: "loading" } | { state: "ok"; data: WhyResult } | { state: "fallback" };

/** End of the session: the pick, why it fits the path, and where to watch it. */
export function WatchThis({
  title,
  path,
  seedCount = 1,
  intent,
  summary,
  onBack,
  onRestart,
}: {
  title: Title & { score?: number; reason?: string };
  path: TitleSummary[];
  /** The first `seedCount` path entries are a starting playlist. */
  seedCount?: number;
  intent: string;
  summary?: string;
  onBack: () => void;
  onRestart: () => void;
}) {
  const poster = posterUrl(title.posterPath, "w500");
  const backdrop = backdropUrl(title.backdropPath, "w1280");
  const why = useWhy(title.key, path, intent, seedCount);
  // "How you got here": a starting playlist is one step.
  const steps: { key: string; title: string }[] = [
    ...(seedCount > 1 ? [{ key: "playlist", title: `Your playlist (${seedCount} songs)` }] : []),
    ...path.slice(seedCount > 1 ? seedCount : 0),
    title,
  ];
  const byTitle = new Map(path.map((p) => [p.title, p]));
  const song = title.mediaType === "song";

  const facts = song ? [title.subtitle, title.year] : [
    title.year,
    title.runtime ? `${title.runtime} min${title.mediaType === "tv" ? " / ep" : ""}` : null,
    title.seasonCount ? `${title.seasonCount} season${title.seasonCount > 1 ? "s" : ""}` : null,
    title.voteCount ? `★ ${title.voteAverage.toFixed(1)}` : null,
  ].filter(Boolean);

  return (
    <main className="relative min-h-0 flex-1 overflow-y-auto">
      <div className="fixed top-3 right-3 z-10">
        <WatchlistNavButton />
      </div>
      {backdrop && (
        <div aria-hidden className="pointer-events-none fixed inset-0 -z-10">
          <img src={backdrop} alt="" className="size-full object-cover opacity-20 blur-md" />
          <div className="absolute inset-0 bg-gradient-to-b from-background/40 via-background/80 to-background" />
        </div>
      )}
      <div className="animate-[rise_500ms_ease-out] mx-auto flex w-full max-w-4xl flex-col gap-8 px-5 py-10 sm:flex-row sm:py-16">
        <div className="mx-auto w-52 shrink-0 sm:mx-0 sm:w-72">
          {poster ? (
            <img
              src={poster}
              alt={title.title}
              className={`w-full rounded-2xl shadow-2xl shadow-black/60 ring-1 ring-white/10 ${song ? "aspect-square object-cover" : ""}`}
            />
          ) : (
            <div className={`${song ? "aspect-square" : "aspect-[2/3]"} w-full rounded-2xl bg-surface-2`} />
          )}
        </div>

        <div className="min-w-0 flex-1 space-y-6">
          <div>
            <p className="text-xs font-medium tracking-[0.25em] text-accent-2 uppercase">{song ? "Listen to this" : "Watch this"}</p>
            <h1 className="mt-2 text-4xl font-semibold tracking-tight text-balance sm:text-5xl">{title.title}</h1>
            <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-muted">
              <MediaBadge type={title.mediaType} />
              {facts.map((f, i) => (
                <span key={i}>{f}</span>
              ))}
              {title.score != null && (
                <span className="rounded-full border border-border px-2 py-0.5 text-xs">
                  <span className="font-semibold" style={{ color: scoreColor(title.score) }}>
                    {title.score}
                  </span>{" "}
                  match
                </span>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {song ? (
              <PlayButton song={title} className="px-4 py-1.5 text-sm" />
            ) : (
              <TrailerButton titleKey={title.key} title={title.title} trailer={title.trailer} />
            )}
            <SaveButton title={title} />
          </div>

          <section className="rounded-2xl border border-border/80 bg-surface/70 p-5 backdrop-blur">
            <h2 className="text-xs font-medium tracking-[0.18em] text-muted uppercase">Why it fits your path</h2>
            {why.state === "loading" && (
              <div className="mt-3 space-y-2" aria-label="Writing an explanation">
                <div className="h-5 w-2/3 animate-pulse rounded bg-surface-2" />
                <div className="h-3.5 w-full animate-pulse rounded bg-surface-2" />
                <div className="h-3.5 w-5/6 animate-pulse rounded bg-surface-2" />
              </div>
            )}
            {why.state === "ok" && (
              <div className="mt-2 space-y-3">
                <p className="text-lg leading-snug font-medium text-foreground">{why.data.headline}</p>
                <p className="text-sm leading-relaxed text-foreground/85">{why.data.why}</p>
                {why.data.threads.length > 0 && (
                  <ul className="space-y-2 pt-1">
                    {why.data.threads.map((t) => {
                      const src = posterUrl(byTitle.get(t.from)?.posterPath ?? null, "w92");
                      const thumb = song ? "size-9" : "h-10 w-7";
                      return (
                        <li key={t.from} className="flex items-center gap-3 text-sm">
                          {src ? (
                            <img src={src} alt="" className={`${thumb} shrink-0 rounded object-cover ring-1 ring-white/10`} />
                          ) : (
                            <span className={`${thumb} shrink-0 rounded bg-surface-2`} />
                          )}
                          <span className="min-w-0">
                            <span className="text-muted">From {t.from}: </span>
                            {t.link}
                          </span>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            )}
            {why.state === "fallback" && (
              <div className="mt-2 space-y-2 text-sm leading-relaxed text-foreground/85">
                {title.reason && <p className="text-base font-medium text-foreground">“{title.reason}”</p>}
                {summary && <p>{summary}</p>}
                {!title.reason && !summary && <p>{title.overview}</p>}
              </div>
            )}
          </section>

          {song ? (
            <section>
              <h2 className="mb-2 text-xs font-medium tracking-[0.18em] text-muted uppercase">What Gemini heard</h2>
              <SongDetails t={title} />
            </section>
          ) : (
            <>
              {(why.state !== "fallback" || title.reason || summary) && (
                <p className="text-sm leading-relaxed text-foreground/75">{title.overview}</p>
              )}
              <Providers t={title} large />
            </>
          )}

          {path.length > 0 && (
            <div>
              <div className="mb-2 text-xs text-muted">How you got here</div>
              <ol className="flex flex-wrap items-center gap-1.5 text-xs">
                {steps.map((p, i) => (
                  <li key={p.key} className="flex items-center gap-1.5">
                    {i > 0 && <span className="text-muted/60">→</span>}
                    <span className={i === steps.length - 1 ? "font-medium text-accent-2" : "text-foreground/80"}>{p.title}</span>
                  </li>
                ))}
              </ol>
            </div>
          )}

          <div className="flex flex-wrap gap-2 pt-2">
            <button
              type="button"
              onClick={onRestart}
              className="rounded-xl bg-accent px-5 py-2.5 text-sm font-medium text-white shadow-lg shadow-accent/25 transition hover:brightness-110"
            >
              Start over
            </button>
            <button
              type="button"
              onClick={onBack}
              className="rounded-xl border border-border bg-surface-2/70 px-5 py-2.5 text-sm transition hover:border-accent/50"
            >
              Back to the network
            </button>
          </div>
        </div>
      </div>
    </main>
  );
}

/** Ask Gemini (via /api/why) how the pick connects to the path; fall back quietly. */
function useWhy(chosen: string, path: TitleSummary[], intent: string, seedCount: number): Why {
  const pathKeys = path.map((p) => p.key).join(",");
  const reqKey = `${pathKeys}>${chosen}|${intent}|${seedCount}`;
  const [result, setResult] = useState<{ key: string; why: Why } | null>(null);

  useEffect(() => {
    if (!pathKeys) return;
    const ctrl = new AbortController();
    fetch("/api/why", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ path: pathKeys.split(","), chosen, intent, seedCount }),
      signal: ctrl.signal,
    })
      .then(async (res) => {
        if (!res.ok) throw new Error(String(res.status));
        setResult({ key: reqKey, why: { state: "ok", data: (await res.json()) as WhyResult } });
      })
      .catch(() => {
        if (!ctrl.signal.aborted) setResult({ key: reqKey, why: { state: "fallback" } });
      });
    return () => ctrl.abort();
  }, [reqKey, pathKeys, chosen, intent, seedCount]);

  if (!pathKeys) return { state: "fallback" };
  return result?.key === reqKey ? result.why : { state: "loading" };
}

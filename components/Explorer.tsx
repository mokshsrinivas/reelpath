"use client";

import dynamic from "next/dynamic";
import { useEffect, useState } from "react";
import { DEFAULT_FILTERS, activeFilterCount, describeFilters } from "@/lib/filters";
import { confidenceTrend, excludedKeys, negativeSignals, roundSig } from "@/lib/session";
import { useSession } from "@/lib/store";
import type { RoundResult } from "@/lib/types";
import { Breadcrumb } from "./Breadcrumb";
import { FilterMenu } from "./FilterMenu";
import { GraphSkeleton } from "./GraphSkeleton";
import { IntentBar } from "./IntentBar";
import { SidePanel } from "./SidePanel";
import { Sparkline } from "./Sparkline";

// The graph library touches `window` on import, so render it client-only.
const NetworkGraph = dynamic(() => import("./NetworkGraph"), { ssr: false });

export function Explorer() {
  const path = useSession((s) => s.path);
  const rounds = useSession((s) => s.rounds);
  const selectedKey = useSession((s) => s.selectedKey);
  const intent = useSession((s) => s.intent);
  const filters = useSession((s) => s.filters);
  const { setRound, select, goDeeper, jumpTo, choose, reset } = useSession.getState();

  const index = path.length - 1;
  const sig = roundSig(
    path.map((p) => p.key),
    intent,
    filters,
  );
  const round: RoundResult | null = rounds[index]?.pathSig === sig ? rounds[index] : null;
  // While the round loads, keep something on screen: this step's stale round (likes or
  // filters changed) dimmed, or the previous step's round with the picked node gliding in.
  const stale = !round ? rounds[index] ?? null : null;
  const previous = !round && !stale && index > 0 ? rounds[index - 1] ?? null : null;
  const leavingTo = previous?.candidates.some((c) => c.key === path[index].key) ? path[index].key : null;

  const [error, setError] = useState<{ sig: string; message: string; offline?: boolean } | null>(null);
  const [retry, setRetry] = useState(0);
  const failed = error?.sig === sig ? error.message : null;

  // Fetch the round for the current path whenever it is missing.
  useEffect(() => {
    if (round) return;
    const ctrl = new AbortController();
    const state = useSession.getState();
    fetch("/api/round", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        path: state.path.map((p) => p.key),
        exclude: excludedKeys(state),
        negatives: negativeSignals(state),
        intent: state.intent,
        filters: state.filters,
      }),
      signal: ctrl.signal,
    })
      .then(async (res) => {
        const body = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(body.error ?? `Couldn't build recommendations (HTTP ${res.status}).`);
        setRound(index, body as RoundResult);
      })
      .catch((e) => {
        if (ctrl.signal.aborted) return;
        const offline = e instanceof TypeError || (typeof navigator !== "undefined" && !navigator.onLine);
        setError({
          sig,
          offline,
          message: offline ? "Can't reach the server. Check your connection." : e instanceof Error ? e.message : String(e),
        });
      });
    return () => ctrl.abort();
  }, [sig, round, index, retry, setRound]);

  const shown = round ?? stale ?? previous;

  // Mean top-match score per round along the current path, for the sparkline.
  const trend = confidenceTrend({ path, rounds });
  const selected =
    shown && selectedKey
      ? selectedKey === shown.center.key
        ? shown.center
        : shown.candidates.find((c) => c.key === selectedKey) ?? null
      : null;

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <header className="relative z-40 flex items-center gap-2 border-b border-border/60 bg-background/70 px-3 py-2 backdrop-blur sm:gap-3 sm:px-4 sm:py-2.5">
        <button
          type="button"
          onClick={reset}
          className="hidden shrink-0 text-xs font-semibold tracking-[0.2em] text-accent uppercase sm:block"
        >
          Reelpath
        </button>
        <span className="hidden h-5 w-px shrink-0 bg-border sm:block" />
        <Breadcrumb path={path} onJump={jumpTo} />
        <Sparkline values={trend.map((t) => t.value)} labels={trend.map((t) => t.label)} />
        <FilterMenu />
        <button
          type="button"
          onClick={reset}
          aria-label="Start over"
          className="shrink-0 rounded-full px-2.5 py-1.5 text-xs text-muted transition hover:bg-surface-2 hover:text-foreground sm:px-3"
        >
          <span className="hidden sm:inline">Start over</span>
          <svg aria-hidden viewBox="0 0 16 16" className="size-4 sm:hidden" fill="none" stroke="currentColor" strokeWidth={1.6}>
            <path d="M2.5 8a5.5 5.5 0 1 0 1.7-4M2.5 2.5v3h3" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </button>
      </header>
      <IntentBar summary={shown?.summary} />

      <main className="relative flex-1 overflow-hidden">
        {shown && (
          <NetworkGraph
            key={shown.pathSig}
            round={shown}
            selectedKey={selectedKey}
            onSelect={select}
            dimmed={!round}
            leavingTo={round ? null : leavingTo}
          />
        )}

        {!shown && !failed && <GraphSkeleton />}

        {!round && !failed && (
          <div
            className={`pointer-events-none absolute inset-x-0 flex justify-center ${shown ? "bottom-6" : "top-1/2 translate-y-24"}`}
            role="status"
          >
            <div className="flex items-center gap-3 rounded-full border border-border bg-surface/90 px-4 py-2 text-sm text-muted shadow-xl backdrop-blur">
              <span className="size-4 animate-spin rounded-full border-2 border-muted/40 border-t-accent" />
              {stale ? "Re-scoring for your changes…" : (
                <span>
                  Mapping titles around <span className="text-foreground">{path[index]?.title}</span>…
                </span>
              )}
            </div>
          </div>
        )}

        {failed && (
          <div className="absolute inset-0 z-10 grid place-items-center bg-background/40 p-6">
            <div className="max-w-sm rounded-2xl border border-border bg-surface p-5 text-center shadow-2xl">
              <p className="text-sm font-medium text-foreground">{error?.offline ? "You're offline" : "Something went wrong"}</p>
              <p className="mt-1 text-sm text-muted">{failed}</p>
              <div className="mt-4 flex justify-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setError(null);
                    setRetry((n) => n + 1);
                  }}
                  className="rounded-lg bg-accent px-3 py-1.5 text-sm text-white hover:brightness-110"
                >
                  Try again
                </button>
                {index > 0 && (
                  <button
                    type="button"
                    onClick={() => jumpTo(index - 1)}
                    className="rounded-lg bg-surface-2 px-3 py-1.5 text-sm hover:bg-border"
                  >
                    Go back a step
                  </button>
                )}
              </div>
            </div>
          </div>
        )}

        {round && round.candidates.length === 0 && (
          <div className="absolute inset-x-0 bottom-8 z-10 flex justify-center px-4">
            <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-2 rounded-2xl border border-border bg-surface/90 px-4 py-2.5 text-sm text-muted backdrop-blur">
              {activeFilterCount(filters) > 0 ? (
                <>
                  <span>Nothing matches your filters ({describeFilters(filters)}) from here.</span>
                  <button
                    type="button"
                    onClick={() => useSession.getState().setFilters(DEFAULT_FILTERS)}
                    className="rounded-lg bg-surface-2 px-2.5 py-1 text-xs text-foreground hover:bg-border"
                  >
                    Clear filters
                  </button>
                </>
              ) : (
                <span>No more recommendations from here. Try jumping back a step.</span>
              )}
            </div>
          </div>
        )}

        {round?.mode === "keywords" && (
          <div
            className="absolute bottom-4 left-4 z-10 rounded-full border border-border bg-surface/90 px-3 py-1 text-[11px] text-muted"
            title="Gemini embeddings are unavailable, so similarity uses genre and keyword overlap."
          >
            Keyword mode: embeddings unavailable
          </div>
        )}

        {round && !selected && round.candidates.length > 0 && (
          <p className="pointer-events-none absolute right-4 bottom-4 hidden max-w-[16rem] text-right text-[11px] leading-snug text-muted/80 md:block">
            Click a title for details. Bigger and closer = better match; dashed teal = wildcard.
          </p>
        )}

        {selected && round && (
          <SidePanel
            key={selected.key}
            title={selected}
            isCenter={selected.key === round.center.key}
            onClose={() => select(null)}
            onDeeper={() => goDeeper(selected)}
            onWatch={() => choose(selected)}
          />
        )}
      </main>
    </div>
  );
}

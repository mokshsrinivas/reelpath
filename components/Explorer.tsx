"use client";

import dynamic from "next/dynamic";
import { useEffect, useState } from "react";
import { confidenceTrend, excludedKeys, negativeSignals, roundSig } from "@/lib/session";
import { useSession } from "@/lib/store";
import type { RoundResult } from "@/lib/types";
import { Breadcrumb } from "./Breadcrumb";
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
  const { setRound, select, goDeeper, jumpTo, choose, reset } = useSession.getState();

  const index = path.length - 1;
  const sig = roundSig(
    path.map((p) => p.key),
    intent,
  );
  const round: RoundResult | null = rounds[index]?.pathSig === sig ? rounds[index] : null;
  const previous = !round && index > 0 ? rounds[index - 1] ?? null : null;

  const [error, setError] = useState<{ sig: string; message: string } | null>(null);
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
      }),
      signal: ctrl.signal,
    })
      .then(async (res) => {
        const body = await res.json();
        if (!res.ok) throw new Error(body.error ?? "Couldn't build recommendations.");
        setRound(index, body as RoundResult);
      })
      .catch((e) => {
        if (!ctrl.signal.aborted) setError({ sig, message: e instanceof Error ? e.message : String(e) });
      });
    return () => ctrl.abort();
  }, [sig, round, index, retry, setRound]);

  const shown = round ?? previous;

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
      <header className="z-10 flex items-center gap-3 border-b border-border/60 bg-background/70 px-4 py-2.5 backdrop-blur">
        <button type="button" onClick={reset} className="shrink-0 text-xs font-semibold tracking-[0.2em] text-accent uppercase">
          Reelpath
        </button>
        <span className="h-5 w-px shrink-0 bg-border" />
        <Breadcrumb path={path} onJump={jumpTo} />
        <Sparkline values={trend.map((t) => t.value)} labels={trend.map((t) => t.label)} />
        <button
          type="button"
          onClick={reset}
          className="shrink-0 rounded-full px-3 py-1.5 text-xs text-muted transition hover:bg-surface-2 hover:text-foreground"
        >
          Start over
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
          />
        )}

        {!round && !failed && (
          <div className="pointer-events-none absolute inset-0 grid place-items-center">
            <div className="flex items-center gap-3 rounded-full border border-border bg-surface/90 px-4 py-2 text-sm text-muted shadow-xl backdrop-blur">
              <span className="size-4 animate-spin rounded-full border-2 border-muted/40 border-t-accent" />
              Mapping titles around <span className="text-foreground">{path[index]?.title}</span>…
            </div>
          </div>
        )}

        {failed && (
          <div className="absolute inset-0 grid place-items-center p-6">
            <div className="max-w-sm rounded-2xl border border-border bg-surface p-5 text-center">
              <p className="text-sm text-red-300">{failed}</p>
              <button
                type="button"
                onClick={() => {
                  setError(null);
                  setRetry((n) => n + 1);
                }}
                className="mt-3 rounded-lg bg-surface-2 px-3 py-1.5 text-sm hover:bg-border"
              >
                Try again
              </button>
            </div>
          </div>
        )}

        {round && round.candidates.length === 0 && (
          <div className="pointer-events-none absolute inset-x-0 bottom-8 text-center text-sm text-muted">
            No more recommendations from here. Try jumping back a step.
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

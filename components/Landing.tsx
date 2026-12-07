"use client";

import type { TitleSummary } from "@/lib/types";
import { SearchBox } from "./SearchBox";
import { WatchlistNavButton } from "./Watchlist";

export function Landing({ onStart }: { onStart: (seed: TitleSummary) => void }) {
  return (
    <main className="relative mx-auto flex min-h-0 w-full max-w-2xl flex-1 flex-col overflow-y-auto px-5 pt-[14vh] pb-12">
      <div className="fixed top-3 right-3 z-10">
        <WatchlistNavButton />
      </div>
      <div className="mb-8 text-center">
        <p className="mb-3 text-xs font-medium tracking-[0.25em] text-accent uppercase">Reelpath</p>
        <h1 className="text-4xl font-semibold tracking-tight sm:text-5xl">What should you watch next?</h1>
        <p className="mx-auto mt-3 max-w-md text-balance text-muted">
          Pick one title. Follow the threads you like. The network learns your taste with every click.
        </p>
      </div>
      <SearchBox onSelect={onStart} autoFocus />
    </main>
  );
}

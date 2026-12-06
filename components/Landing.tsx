"use client";

import { useState } from "react";
import type { TitleSummary } from "@/lib/types";
import { SearchBox } from "./SearchBox";
import { TitlePreview } from "./TitlePreview";

export function Landing() {
  const [selected, setSelected] = useState<TitleSummary | null>(null);

  return (
    <main className="mx-auto flex w-full max-w-2xl flex-1 flex-col px-5 pt-[14vh] pb-12">
      <div className="mb-8 text-center">
        <p className="mb-3 text-xs font-medium uppercase tracking-[0.25em] text-accent">Reelpath</p>
        <h1 className="text-4xl font-semibold tracking-tight sm:text-5xl">What should you watch next?</h1>
        <p className="mx-auto mt-3 max-w-md text-balance text-muted">
          Pick one title. Follow the threads you like. The network learns your taste with every click.
        </p>
      </div>

      <SearchBox onSelect={setSelected} autoFocus />

      {selected && (
        <div className="mt-8">
          <TitlePreview key={selected.key} summary={selected} />
        </div>
      )}
    </main>
  );
}

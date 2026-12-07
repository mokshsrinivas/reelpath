"use client";

import { useSession } from "@/lib/store";
import type { Kind, TitleSummary } from "@/lib/types";
import { PlaylistDraft } from "./PlaylistDraft";
import { SearchBox } from "./SearchBox";
import { WatchlistNavButton } from "./Watchlist";

const COPY: Record<Kind, { heading: string; sub: string }> = {
  screen: {
    heading: "What should you watch next?",
    sub: "Pick one title. Follow the threads you like. The network learns your taste with every click.",
  },
  song: {
    heading: "What should you listen to next?",
    sub: "Pick one song. Gemini listens to every preview, so the network follows how songs sound and feel, not just who made them.",
  },
};

export function Landing({ onStart }: { onStart: (seed: TitleSummary) => void }) {
  const mode = useSession((s) => s.mode);
  const draft = useSession((s) => s.draft);
  const { heading, sub } = COPY[mode];
  return (
    <main className="relative mx-auto flex min-h-0 w-full max-w-2xl flex-1 flex-col overflow-y-auto px-5 pt-[12vh] pb-12">
      <div className="fixed top-3 right-3 z-10">
        <WatchlistNavButton />
      </div>
      <div className="mb-8 text-center">
        <p className="mb-5 text-xs font-medium tracking-[0.25em] text-accent uppercase">Reelpath</p>
        <ModeSwitch mode={mode} />
        <h1 className="mt-6 text-4xl font-semibold tracking-tight sm:text-5xl">{heading}</h1>
        <p className="mx-auto mt-3 max-w-md text-balance text-muted">{sub}</p>
      </div>
      <SearchBox
        key={mode}
        kind={mode}
        onSelect={onStart}
        autoFocus
        {...(mode === "song" ? { onAdd: useSession.getState().addToDraft, added: new Set(draft.map((d) => d.key)) } : {})}
      />
      {mode === "song" && <PlaylistDraft />}
    </main>
  );
}

function ModeSwitch({ mode }: { mode: Kind }) {
  const options: { value: Kind; label: string }[] = [
    { value: "screen", label: "Movies & TV" },
    { value: "song", label: "Songs" },
  ];
  return (
    <div role="radiogroup" aria-label="What to explore" className="inline-flex rounded-full border border-border bg-surface/70 p-1">
      {options.map((o) => {
        const on = o.value === mode;
        return (
          <button
            key={o.value}
            type="button"
            role="radio"
            aria-checked={on}
            onClick={() => useSession.getState().setMode(o.value)}
            className={`rounded-full px-4 py-1.5 text-sm transition ${
              on ? "bg-accent text-white shadow-lg shadow-accent/25" : "text-muted hover:text-foreground"
            }`}
          >
            {o.label}
          </button>
        );
      })}
    </div>
  );
}

"use client";

import { posterUrl } from "@/lib/images";
import { useSession } from "@/lib/store";
import { IntentPicker, keywordChips, useTitleDetails } from "./IntentPicker";
import { WatchlistNavButton } from "./Watchlist";

/** After picking a seed: "What do you love about it?" Optional; shapes every later round. */
export function IntentStep() {
  const seed = useSession((s) => s.path[0]);
  const intent = useSession((s) => s.intent);
  const { setIntent, reset } = useSession.getState();
  const details = useTitleDetails(seed?.key);
  const poster = posterUrl(seed?.posterPath ?? null, "w342");

  if (!seed) return null;
  return (
    <main className="mx-auto flex min-h-0 w-full max-w-2xl flex-1 flex-col overflow-y-auto px-5 pt-[10vh] pb-12">
      <div className="fixed top-3 right-3 z-10">
        <WatchlistNavButton />
      </div>
      <button
        type="button"
        onClick={reset}
        className="mb-8 self-center text-xs font-medium tracking-[0.25em] text-accent uppercase"
      >
        Reelpath
      </button>
      <div className="flex items-center gap-5">
        {poster && <img src={poster} alt="" className="w-20 shrink-0 rounded-xl ring-1 ring-white/10" />}
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-balance sm:text-3xl">
            What do you love about <span className="text-accent">{seed.title}</span>?
          </h1>
          <p className="mt-2 text-sm text-muted">
            Optional. Pick a few or write your own; it steers every round, and you can change it anytime.
          </p>
        </div>
      </div>
      <div className="mt-8">
        <IntentPicker
          initial={intent}
          keywords={keywordChips(details)}
          keywordsLoading={details === undefined}
          submitLabel="Show me the network"
          onSubmit={setIntent}
          onCancel={() => setIntent("")}
          autoFocus
        />
      </div>
    </main>
  );
}

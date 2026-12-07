"use client";

import { posterUrl } from "@/lib/images";
import { useSession } from "@/lib/store";
import { kindOf } from "@/lib/types";
import { IntentPicker, keywordChips, useTitleDetails } from "./IntentPicker";
import { PlayButton } from "./Player";
import { WatchlistNavButton } from "./Watchlist";

/** After picking a seed: "What do you love about it?" Optional; shapes every later round. */
export function IntentStep() {
  const seed = useSession((s) => s.path[0]);
  const intent = useSession((s) => s.intent);
  const { setIntent, reset } = useSession.getState();
  const details = useTitleDetails(seed?.key);
  const poster = posterUrl(seed?.posterPath ?? null, "w342");

  if (!seed) return null;
  const song = kindOf(seed) === "song";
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
        {poster && (
          <img src={poster} alt="" className={`${song ? "size-24" : "w-20"} shrink-0 rounded-xl object-cover ring-1 ring-white/10`} />
        )}
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-balance sm:text-3xl">
            What do you love about <span className="text-accent">{seed.title}</span>
            {song && seed.subtitle && <span className="text-muted"> by {seed.subtitle}</span>}?
          </h1>
          <p className="mt-2 text-sm text-muted">
            {song
              ? "Optional. A sound, a feeling, a memory: it steers every round, and you can change it anytime."
              : "Optional. Pick a few or write your own; it steers every round, and you can change it anytime."}
          </p>
          {song && (
            <div className="mt-3">
              <PlayButton song={seed} />
            </div>
          )}
        </div>
      </div>
      {song && details === undefined && (
        <p className="mt-6 flex items-center gap-2 text-xs text-muted">
          <span className="size-3 animate-spin rounded-full border-2 border-muted/40 border-t-accent" />
          Listening to the preview to suggest what stands out…
        </p>
      )}
      <div className="mt-8">
        <IntentPicker
          kind={song ? "song" : "screen"}
          initial={intent}
          keywords={keywordChips(details)}
          keywordsLoading={details === undefined}
          submitLabel={song ? "Show me the songs" : "Show me the network"}
          onSubmit={setIntent}
          onCancel={() => setIntent("")}
          autoFocus
        />
      </div>
    </main>
  );
}

"use client";

import { useShallow } from "zustand/react/shallow";
import { posterUrl } from "@/lib/images";
import { useSession } from "@/lib/store";
import { kindOf } from "@/lib/types";
import { IntentPicker, useSeedChips } from "./IntentPicker";
import { PlayButton } from "./Player";
import { PlaylistCover } from "./PlaylistCover";
import { WatchlistNavButton } from "./Watchlist";

/** After picking a seed (or a playlist): "What do you love about it?" Optional; shapes every later round. */
export function IntentStep() {
  const seeds = useSession(useShallow((s) => s.path.slice(0, Math.max(1, s.seedCount ?? 1))));
  const intent = useSession((s) => s.intent);
  const { setIntent, reset } = useSession.getState();
  const { chips, loading } = useSeedChips();
  const seed = seeds[0];

  if (!seed) return null;
  const song = kindOf(seed) === "song";
  const playlist = seeds.length > 1;
  const poster = posterUrl(seed.posterPath, "w342");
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
        {playlist ? (
          <PlaylistCover songs={seeds} />
        ) : (
          poster && <img src={poster} alt="" className={`${song ? "size-24" : "w-20"} shrink-0 rounded-xl object-cover ring-1 ring-white/10`} />
        )}
        <div className="min-w-0">
          <h1 className="text-2xl font-semibold tracking-tight text-balance sm:text-3xl">
            {playlist ? (
              <>
                What do you love about <span className="text-accent">this playlist</span>?
              </>
            ) : (
              <>
                What do you love about <span className="text-accent">{seed.title}</span>
                {song && seed.subtitle && <span className="text-muted"> by {seed.subtitle}</span>}?
              </>
            )}
          </h1>
          <p className="mt-2 text-sm text-muted">
            {playlist
              ? "Optional. The network starts from what these songs share; say what ties them together for you."
              : song
                ? "Optional. A sound, a feeling, a memory: it steers every round, and you can change it anytime."
                : "Optional. Pick a few or write your own; it steers every round, and you can change it anytime."}
          </p>
          {song && !playlist && (
            <div className="mt-3">
              <PlayButton song={seed} />
            </div>
          )}
        </div>
      </div>
      {playlist && (
        <ul className="mt-5 flex flex-wrap gap-1.5">
          {seeds.map((s) => (
            <li key={s.key} className="flex items-center gap-1.5 rounded-full border border-border bg-surface/60 py-0.5 pr-3 pl-0.5 text-xs">
              <PlayButton song={s} variant="round" size={24} />
              <span className="max-w-[12rem] truncate">{s.title}</span>
              <span className="text-muted">· {s.subtitle}</span>
            </li>
          ))}
        </ul>
      )}
      {song && loading && (
        <p className="mt-6 flex items-center gap-2 text-xs text-muted">
          <span className="size-3 animate-spin rounded-full border-2 border-muted/40 border-t-accent" />
          {playlist ? "Listening to the playlist to find what the songs share…" : "Listening to the preview to suggest what stands out…"}
        </p>
      )}
      <div className="mt-8">
        <IntentPicker
          key={loading ? "base" : "kw"}
          kind={song ? "song" : "screen"}
          initial={intent}
          keywords={chips}
          keywordsLoading={loading}
          submitLabel={song ? "Show me the songs" : "Show me the network"}
          onSubmit={setIntent}
          onCancel={() => setIntent("")}
          autoFocus
        />
      </div>
    </main>
  );
}

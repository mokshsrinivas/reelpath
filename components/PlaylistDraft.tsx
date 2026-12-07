"use client";

import { MAX_PLAYLIST } from "@/lib/config";
import { posterUrl } from "@/lib/images";
import { useSession } from "@/lib/store";
import { PlayButton } from "./Player";

/** Songs landing page: the playlist being built. Start from its shared vibe once it has 2+ songs. */
export function PlaylistDraft() {
  const draft = useSession((s) => s.draft);
  const { removeFromDraft, clearDraft, startFromPlaylist } = useSession.getState();

  if (draft.length === 0) {
    return (
      <p className="mt-4 text-center text-xs text-muted">
        Pick a song to start from it, or press <span className="text-foreground">+</span> on a few to start from a
        playlist&rsquo;s shared vibe.
      </p>
    );
  }
  return (
    <section aria-label="Your playlist" className="mt-5 rounded-2xl border border-border bg-surface/70 p-3 backdrop-blur">
      <div className="mb-2 flex items-center justify-between px-1">
        <h2 className="text-sm font-medium">
          Your playlist <span className="text-muted">· {draft.length}/{MAX_PLAYLIST}</span>
        </h2>
        <button type="button" onClick={clearDraft} className="rounded-md px-2 py-0.5 text-xs text-muted hover:bg-surface-2 hover:text-foreground">
          Clear
        </button>
      </div>
      <ul className="max-h-64 space-y-0.5 overflow-y-auto">
        {draft.map((t) => {
          const src = posterUrl(t.posterPath, "w92");
          return (
            <li key={t.key} className="flex items-center gap-3 rounded-xl px-1.5 py-1.5 hover:bg-surface-2/60">
              {src ? <img src={src} alt="" className="size-9 shrink-0 rounded-md object-cover" /> : <span className="size-9 rounded-md bg-surface-2" />}
              <div className="min-w-0 flex-1 text-sm leading-tight">
                <p className="truncate">{t.title}</p>
                <p className="truncate text-xs text-muted">{t.subtitle}</p>
              </div>
              <PlayButton song={t} variant="round" size={28} />
              <button
                type="button"
                onClick={() => removeFromDraft(t.key)}
                aria-label={`Remove ${t.title} from your playlist`}
                className="grid size-7 place-items-center rounded-full text-muted hover:bg-surface-2 hover:text-foreground"
              >
                <svg viewBox="0 0 16 16" className="size-3.5" fill="none" stroke="currentColor" strokeWidth={1.75}>
                  <path d="m4 4 8 8M12 4l-8 8" strokeLinecap="round" />
                </svg>
              </button>
            </li>
          );
        })}
      </ul>
      <button
        type="button"
        disabled={draft.length < 2}
        onClick={() => {
          startFromPlaylist(draft);
          clearDraft();
        }}
        className="mt-3 w-full rounded-xl bg-accent px-4 py-2.5 text-sm font-medium text-white shadow-lg shadow-accent/25 transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-40 disabled:shadow-none"
      >
        {draft.length < 2 ? "Add at least one more song" : `Start from this playlist's vibe (${draft.length} songs)`}
      </button>
    </section>
  );
}

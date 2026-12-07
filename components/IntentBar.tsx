"use client";

import { useSession } from "@/lib/store";
import { kindOf } from "@/lib/types";
import { IntentPicker, keywordChips, useTitleDetails } from "./IntentPicker";
import { usePopover } from "./usePopover";

/** Under the header: what the user said they like (editable) and Gemini's read of their taste. */
export function IntentBar({ summary }: { summary?: string }) {
  const intent = useSession((s) => s.intent);
  const seedKey = useSession((s) => s.path[0]?.key);
  const { open, setOpen, ref } = usePopover();
  const details = useTitleDetails(open ? seedKey : undefined);

  return (
    <div className="relative z-30 flex min-h-8 items-center gap-3 border-b border-border/40 bg-background/50 px-4 py-1.5 text-xs backdrop-blur">
      <div ref={ref} className="relative shrink-0">
        <button
          type="button"
          onClick={() => setOpen((o) => !o)}
          aria-expanded={open}
          className="flex max-w-[22rem] items-center gap-1.5 rounded-full border border-border/70 px-2.5 py-1 text-muted transition hover:border-accent/60 hover:text-foreground"
        >
          <span className="shrink-0 text-muted/80">Looking for:</span>
          <span className={`truncate ${intent ? "text-foreground" : "italic"}`}>{intent || "anything, add what you like"}</span>
          <svg viewBox="0 0 16 16" className="size-3 shrink-0" fill="none" stroke="currentColor" strokeWidth={1.6}>
            <path d="M10.5 2.5l3 3L6 13H3v-3z" strokeLinejoin="round" />
          </svg>
        </button>
        {open && (
          <div className="absolute top-full left-0 mt-2 w-[min(34rem,calc(100vw-2rem))] rounded-2xl border border-border bg-surface/95 p-4 shadow-2xl shadow-black/60 backdrop-blur-xl">
            <p className="mb-3 text-sm text-foreground">What are you in the mood for? This re-scores the current round.</p>
            <IntentPicker
              // Re-parse the saved text once the seed's keyword chips are known.
              key={details ? "kw" : "base"}
              keywordsLoading={details === undefined}
              kind={seedKey && kindOf(seedKey) === "song" ? "song" : "screen"}
              initial={intent}
              keywords={keywordChips(details)}
              submitLabel="Update"
              cancelLabel="Cancel"
              onSubmit={(v) => {
                useSession.getState().setIntent(v);
                setOpen(false);
              }}
              onCancel={() => setOpen(false)}
            />
          </div>
        )}
      </div>
      <HiddenTitles />
      {summary && (
        <p className="min-w-0 truncate text-muted" title={summary}>
          <span className="mr-1.5 text-accent-2">✦</span>
          {summary}
        </p>
      )}
    </div>
  );
}

/** "Not for me (n)": the hidden titles, each restorable. */
function HiddenTitles() {
  const disliked = useSession((s) => s.disliked);
  const { open, setOpen, ref } = usePopover();
  if (disliked.length === 0) return null;
  return (
    <div ref={ref} className="relative shrink-0">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className="flex items-center gap-1 rounded-full border border-border/70 px-2.5 py-1 text-muted transition hover:border-accent/60 hover:text-foreground"
      >
        Not for me <span className="tabular-nums text-foreground">{disliked.length}</span>
      </button>
      {open && (
        <div className="absolute top-full left-0 mt-2 w-[min(18rem,calc(100vw-2rem))] rounded-2xl border border-border bg-surface/95 p-2 shadow-2xl shadow-black/60 backdrop-blur-xl">
          <p className="px-2 pt-1 pb-2 text-[11px] text-muted">Hidden this session. Recommendations steer away from these.</p>
          <ul className="max-h-64 overflow-y-auto">
            {disliked.map((d) => (
              <li key={d.key} className="flex items-center gap-2 rounded-lg px-2 py-1.5 hover:bg-surface-2">
                <span className="min-w-0 flex-1 truncate text-foreground">{d.title}</span>
                <button
                  type="button"
                  onClick={() => useSession.getState().undislike(d.key)}
                  className="shrink-0 rounded-md px-2 py-0.5 text-[11px] text-muted hover:bg-border hover:text-foreground"
                >
                  Restore
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

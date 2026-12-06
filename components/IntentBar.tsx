"use client";

import { useEffect, useRef, useState } from "react";
import { useSession } from "@/lib/store";
import { IntentPicker, keywordChips, useTitleDetails } from "./IntentPicker";

/** Under the header: what the user said they like (editable) and Gemini's read of their taste. */
export function IntentBar({ summary }: { summary?: string }) {
  const intent = useSession((s) => s.intent);
  const seedKey = useSession((s) => s.path[0]?.key);
  const [open, setOpen] = useState(false);
  const details = useTitleDetails(open ? seedKey : undefined);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    const onDown = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    window.addEventListener("keydown", onKey);
    window.addEventListener("mousedown", onDown);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("mousedown", onDown);
    };
  }, [open]);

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
      {summary && (
        <p className="min-w-0 truncate text-muted" title={summary}>
          <span className="mr-1.5 text-accent-2">✦</span>
          {summary}
        </p>
      )}
    </div>
  );
}

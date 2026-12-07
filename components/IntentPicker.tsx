"use client";

import { useEffect, useMemo, useState } from "react";
import { MAX_INTENT_CHARS } from "@/lib/config";
import { useShallow } from "zustand/react/shallow";
import { useSession } from "@/lib/store";
import type { Kind, Title, TitleKey } from "@/lib/types";

/** Broad "what I like about it" vibes; the seed's own TMDB keywords are added after these. */
export const VIBES = [
  "Mind-bending",
  "Dark humor",
  "Slow burn",
  "Feel-good",
  "Twisty plot",
  "Great characters",
  "Visually stunning",
  "Fast-paced",
  "Emotional",
  "Cozy",
  "Suspense",
  "World-building",
] as const;

/** Songs: how it sounds and what it makes you feel. The seed's own moods/instruments are added after these. */
export const SONG_VIBES = [
  "Melancholic",
  "Euphoric",
  "Driving beat",
  "Dreamy",
  "Raw vocals",
  "Lush production",
  "Nostalgic",
  "Late-night",
  "Danceable",
  "Chill",
  "Cathartic build",
  "Lyrics that hit",
] as const;

export const vibesFor = (kind: Kind): readonly string[] => (kind === "song" ? SONG_VIBES : VIBES);

const SEP = ", ";

/** "a, b, some free text" → chips that match an option + the leftover free text. */
export function splitIntent(intent: string, options: string[]): { chips: string[]; text: string } {
  const lower = new Map(options.map((o) => [o.toLowerCase(), o]));
  const chips: string[] = [];
  const rest: string[] = [];
  for (const part of intent.split(",").map((p) => p.trim()).filter(Boolean)) {
    const match = lower.get(part.toLowerCase());
    if (match && !chips.includes(match)) chips.push(match);
    else rest.push(part);
  }
  return { chips, text: rest.join(SEP) };
}

export function joinIntent(chips: string[], text: string): string {
  return [...chips, text.trim()].filter(Boolean).join(SEP).slice(0, MAX_INTENT_CHARS);
}

/** Seed keywords worth offering as chips: short, readable, not already a vibe. */
export function keywordChips(t: Title | null | undefined, max = 6): string[] {
  if (!t) return [];
  const vibes = new Set([...VIBES, ...SONG_VIBES].map((v) => v.toLowerCase()));
  return t.keywords
    .filter((k) => k.length >= 3 && k.length <= 22 && !vibes.has(k.toLowerCase()) && !/\d{4}|based on|sequel/i.test(k))
    .slice(0, max);
}

/** A playlist's chips: the moods/instruments most of its songs share, most common first. */
export function playlistChips(titles: Title[], max = 8): string[] {
  const counts = new Map<string, { label: string; n: number; first: number }>();
  titles.forEach((t) =>
    keywordChips(t, 20).forEach((k, i) => {
      const key = k.toLowerCase();
      const c = counts.get(key);
      if (c) c.n++;
      else counts.set(key, { label: k, n: 1, first: i });
    }),
  );
  return [...counts.values()]
    .sort((a, b) => b.n - a.n || a.first - b.first)
    .slice(0, max)
    .map((c) => c.label);
}

/** Chips for the session's seed: its own keywords, or a playlist's shared ones. `loading` until they're known. */
export function useSeedChips(enabled = true): { chips: string[]; loading: boolean } {
  const seeds = useSession(useShallow((s) => s.path.slice(0, Math.max(1, s.seedCount ?? 1))));
  const keys = enabled ? seeds.map((s) => s.key).join(",") : "";
  const [state, setState] = useState<{ keys: string; titles: Title[] } | null>(null);
  useEffect(() => {
    if (!keys) return;
    const ctrl = new AbortController();
    Promise.all(
      keys.split(",").map((k) =>
        fetch(`/api/title/${encodeURIComponent(k)}`, { signal: ctrl.signal })
          .then((r) => (r.ok ? r.json() : null))
          .then((b: { title?: Title } | null) => b?.title ?? null)
          .catch(() => null),
      ),
    ).then((ts) => !ctrl.signal.aborted && setState({ keys, titles: ts.filter((t): t is Title => !!t) }));
    return () => ctrl.abort();
  }, [keys]);
  if (!keys) return { chips: [], loading: false };
  if (state?.keys !== keys) return { chips: [], loading: true };
  return { chips: state.titles.length > 1 ? playlistChips(state.titles) : keywordChips(state.titles[0]), loading: false };
}

/**
 * Load the full title (for its keywords). Cached server-side, so this is cheap.
 * `undefined` while loading, `null` if it failed (callers just skip keyword chips).
 */
export function useTitleDetails(key: TitleKey | undefined): Title | null | undefined {
  const [state, setState] = useState<{ key: TitleKey; title: Title | null } | null>(null);
  useEffect(() => {
    if (!key) return;
    const ctrl = new AbortController();
    fetch(`/api/title/${encodeURIComponent(key)}`, { signal: ctrl.signal })
      .then((r) => (r.ok ? r.json() : null))
      .then((body: { title?: Title } | null) => setState({ key, title: body?.title ?? null }))
      .catch(() => !ctrl.signal.aborted && setState({ key, title: null }));
    return () => ctrl.abort();
  }, [key]);
  if (!key) return null;
  return state && state.key === key ? state.title : undefined;
}

/** Chips + free text. Controlled by `initial`; calls onSubmit with the joined string. */
export function IntentPicker({
  initial,
  keywords,
  submitLabel,
  onSubmit,
  onCancel,
  cancelLabel = "Skip",
  autoFocus,
  keywordsLoading = false,
  kind = "screen",
}: {
  initial: string;
  keywords: string[];
  submitLabel: string;
  onSubmit: (intent: string) => void;
  onCancel: () => void;
  cancelLabel?: string;
  autoFocus?: boolean;
  /** Show placeholder chips while the seed's keywords load. */
  keywordsLoading?: boolean;
  kind?: Kind;
}) {
  const vibes = vibesFor(kind);
  const options = useMemo(() => [...vibes, ...keywords], [vibes, keywords]);
  const start = useMemo(() => splitIntent(initial, options), [initial, options]);
  const [chips, setChips] = useState<string[]>(start.chips);
  const [text, setText] = useState(start.text);
  const value = joinIntent(chips, text);

  const toggle = (c: string) => setChips((cs) => (cs.includes(c) ? cs.filter((x) => x !== c) : [...cs, c]));

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        onSubmit(value);
      }}
    >
      <div className="flex flex-wrap gap-2">
        {options.map((o, i) => {
          const on = chips.includes(o);
          return (
            <button
              key={o}
              type="button"
              aria-pressed={on}
              onClick={() => toggle(o)}
              className={`rounded-full border px-3 py-1.5 text-sm transition ${
                on
                  ? "border-accent bg-accent/20 text-foreground"
                  : `border-border bg-surface-2/60 text-muted hover:border-accent/50 hover:text-foreground ${
                      i >= vibes.length ? "italic" : ""
                    }`
              }`}
            >
              {o}
            </button>
          );
        })}
        {keywordsLoading &&
          [64, 88, 72, 96].map((w, i) => (
            <span key={i} aria-hidden className="h-[34px] animate-pulse rounded-full bg-surface-2/80" style={{ width: w }} />
          ))}
      </div>
      <input
        value={text}
        onChange={(e) => setText(e.target.value)}
        maxLength={MAX_INTENT_CHARS}
        autoFocus={autoFocus}
        placeholder={
          kind === "song"
            ? "Or in your own words: “the way the chorus opens up”, “sounds like driving at night”…"
            : "Or in your own words: “the banter”, “morally grey leads”…"
        }
        className="mt-4 w-full rounded-xl border border-border bg-surface-2/60 px-4 py-3 text-sm outline-none placeholder:text-muted/70 focus:border-accent/70"
      />
      <div className="mt-4 flex items-center justify-end gap-2">
        <button
          type="button"
          onClick={onCancel}
          className="rounded-xl px-4 py-2.5 text-sm text-muted transition hover:bg-surface-2 hover:text-foreground"
        >
          {cancelLabel}
        </button>
        <button
          type="submit"
          className="rounded-xl bg-accent px-5 py-2.5 text-sm font-medium text-white shadow-lg shadow-accent/25 transition hover:brightness-110"
        >
          {submitLabel}
        </button>
      </div>
    </form>
  );
}

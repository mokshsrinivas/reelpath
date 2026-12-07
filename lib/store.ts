"use client";

import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import { MAX_INTENT_CHARS } from "./config";
import { DEFAULT_FILTERS, cleanFilters, type Filters } from "./filters";
import { emptySession, normalizeIntent, pushTitle, startSession, truncateTo, type SessionData } from "./session";
import { kindOf, type Kind, type RoundResult, type Title, type TitleKey, type TitleSummary } from "./types";

interface SessionStore extends SessionData {
  /** Node whose details are open in the side panel. */
  selectedKey: TitleKey | null;
  /** Set when the user picks "Watch this"; ends the session. */
  chosen: Title | null;
  /** What the user said they like about the seed (chips + free text). Kept for the whole session. */
  intent: string;
  /** True right after picking a seed, until the "what do you like about it?" step is answered or skipped. */
  intentPending: boolean;
  /** Round filters (type / max runtime / years). Kept across "Start over". */
  filters: Filters;
  /** Titles marked "Not for me": never shown again this session, and steer the profile away. */
  disliked: TitleSummary[];
  /** Landing page mode: movies & TV, or songs. Follows the seed; kept across "Start over". */
  mode: Kind;

  setMode: (mode: Kind) => void;
  start: (seed: TitleSummary) => void;
  goDeeper: (t: TitleSummary) => void;
  jumpTo: (index: number) => void;
  setRound: (index: number, round: RoundResult) => void;
  select: (key: TitleKey | null) => void;
  choose: (t: Title) => void;
  setIntent: (intent: string) => void;
  setFilters: (filters: Filters) => void;
  dislike: (t: TitleSummary) => void;
  undislike: (key: TitleKey) => void;
  /** Undo "Watch this" and go back to the network. */
  unchoose: () => void;
  reset: () => void;
}

/** Strip a full Title down to the summary we keep in the path. */
export function toSummary(t: TitleSummary): TitleSummary {
  const { key, id, mediaType, title, year, posterPath, overview, voteAverage, voteCount, popularity, subtitle } = t;
  return {
    key,
    id,
    mediaType,
    title,
    year,
    posterPath,
    overview,
    voteAverage,
    voteCount,
    popularity,
    ...(subtitle ? { subtitle } : {}),
  };
}

export const useSession = create<SessionStore>()(
  persist(
    (set) => ({
      ...emptySession(),
      selectedKey: null,
      chosen: null,
      intent: "",
      intentPending: false,
      filters: DEFAULT_FILTERS,
      disliked: [],
      mode: "screen",

      setMode: (mode) => set({ mode }),
      start: (seed) =>
        set({
          ...startSession(toSummary(seed)),
          selectedKey: null,
          chosen: null,
          intent: "",
          intentPending: true,
          disliked: [],
          mode: kindOf(seed),
        }),
      goDeeper: (t) => set((s) => ({ ...pushTitle(s, toSummary(t)), selectedKey: null })),
      jumpTo: (index) => set((s) => ({ ...truncateTo(s, index), selectedKey: null })),
      setRound: (index, round) => set((s) => ({ rounds: { ...s.rounds, [index]: round } })),
      select: (key) => set({ selectedKey: key }),
      choose: (t) => set({ chosen: t, selectedKey: null }),
      setIntent: (intent) => set({ intent: normalizeIntent(intent).slice(0, MAX_INTENT_CHARS), intentPending: false }),
      setFilters: (filters) => set({ filters: cleanFilters(filters), selectedKey: null }),
      unchoose: () => set({ chosen: null }),
      dislike: (t) =>
        set((s) =>
          s.disliked.some((d) => d.key === t.key) || s.path.some((p) => p.key === t.key)
            ? s
            : { disliked: [...s.disliked, toSummary(t)], selectedKey: null },
        ),
      undislike: (key) => set((s) => ({ disliked: s.disliked.filter((d) => d.key !== key) })),
      reset: () =>
        set({ ...emptySession(), selectedKey: null, chosen: null, intent: "", intentPending: false, disliked: [] }),
    }),
    {
      name: "reelpath-session",
      // Bump when RoundResult's shape changes; older saved sessions are discarded.
      version: 7,
      migrate: () =>
        ({
          ...emptySession(),
          chosen: null,
          intent: "",
          intentPending: false,
          filters: DEFAULT_FILTERS,
          disliked: [],
          mode: "screen",
        }) as unknown as SessionStore,
      storage: createJSONStorage(() => sessionStorage),
      partialize: (s) => ({
        path: s.path,
        rounds: s.rounds,
        chosen: s.chosen,
        intent: s.intent,
        intentPending: s.intentPending,
        filters: s.filters,
        disliked: s.disliked,
        mode: s.mode,
      }),
      // Rehydrated manually after mount to avoid a server/client mismatch.
      skipHydration: true,
    },
  ),
);

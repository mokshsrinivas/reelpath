"use client";

import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import { emptySession, pushTitle, startSession, truncateTo, type SessionData } from "./session";
import type { RoundResult, Title, TitleKey, TitleSummary } from "./types";

interface SessionStore extends SessionData {
  /** Node whose details are open in the side panel. */
  selectedKey: TitleKey | null;
  /** Set when the user picks "Watch this"; ends the session. */
  chosen: Title | null;

  start: (seed: TitleSummary) => void;
  goDeeper: (t: TitleSummary) => void;
  jumpTo: (index: number) => void;
  setRound: (index: number, round: RoundResult) => void;
  select: (key: TitleKey | null) => void;
  choose: (t: Title) => void;
  reset: () => void;
}

/** Strip a full Title down to the summary we keep in the path. */
export function toSummary(t: TitleSummary): TitleSummary {
  const { key, id, mediaType, title, year, posterPath, overview, voteAverage, voteCount, popularity } = t;
  return { key, id, mediaType, title, year, posterPath, overview, voteAverage, voteCount, popularity };
}

export const useSession = create<SessionStore>()(
  persist(
    (set) => ({
      ...emptySession(),
      selectedKey: null,
      chosen: null,

      start: (seed) => set({ ...startSession(toSummary(seed)), selectedKey: null, chosen: null }),
      goDeeper: (t) => set((s) => ({ ...pushTitle(s, toSummary(t)), selectedKey: null })),
      jumpTo: (index) => set((s) => ({ ...truncateTo(s, index), selectedKey: null })),
      setRound: (index, round) => set((s) => ({ rounds: { ...s.rounds, [index]: round } })),
      select: (key) => set({ selectedKey: key }),
      choose: (t) => set({ chosen: t, selectedKey: null }),
      reset: () => set({ ...emptySession(), selectedKey: null, chosen: null }),
    }),
    {
      name: "reelpath-session",
      // Bump when RoundResult's shape changes; older saved sessions are discarded.
      version: 3,
      migrate: () => ({ ...emptySession(), chosen: null }) as unknown as SessionStore,
      storage: createJSONStorage(() => sessionStorage),
      partialize: (s) => ({ path: s.path, rounds: s.rounds, chosen: s.chosen }),
      // Rehydrated manually after mount to avoid a server/client mismatch.
      skipHydration: true,
    },
  ),
);

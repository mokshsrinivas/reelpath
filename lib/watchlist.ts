"use client";

import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import { toSummary } from "./store";
import type { TitleKey, TitleSummary } from "./types";

export interface WatchlistItem {
  title: TitleSummary;
  addedAt: number;
  /** Gemini's short reason, if it was added from a round. */
  reason?: string;
}

interface WatchlistStore {
  items: WatchlistItem[];
  /** Drawer visibility (not persisted). */
  open: boolean;
  toggle: (t: TitleSummary & { reason?: string }) => void;
  remove: (key: TitleKey) => void;
  setOpen: (open: boolean) => void;
}

/** Saved across sessions (localStorage), newest first. */
export const useWatchlist = create<WatchlistStore>()(
  persist(
    (set) => ({
      items: [],
      open: false,
      toggle: (t) =>
        set((s) =>
          s.items.some((i) => i.title.key === t.key)
            ? { items: s.items.filter((i) => i.title.key !== t.key) }
            : { items: [{ title: toSummary(t), addedAt: Date.now(), ...(t.reason ? { reason: t.reason } : {}) }, ...s.items] },
        ),
      remove: (key) => set((s) => ({ items: s.items.filter((i) => i.title.key !== key) })),
      setOpen: (open) => set({ open }),
    }),
    {
      name: "reelpath-watchlist",
      version: 1,
      storage: createJSONStorage(() => localStorage),
      partialize: (s) => ({ items: s.items }),
      skipHydration: true,
    },
  ),
);

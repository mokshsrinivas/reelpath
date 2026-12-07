"use client";

import { create } from "zustand";
import { useShallow } from "zustand/react/shallow";
import type { TitleKey, TitleSummary } from "./types";

/**
 * One shared audio element for 30-second song previews: starting a clip stops
 * whatever was playing. Clips stream through /api/songs/preview/[id], which
 * redirects to a freshly signed Deezer URL (theirs expire after ~15 minutes).
 */

export type PlayerStatus = "loading" | "playing" | "paused" | "error";

interface PlayerStore {
  current: Pick<TitleSummary, "key" | "id" | "title" | "subtitle" | "posterPath"> | null;
  status: PlayerStatus;
  /** 0..1 through the clip. */
  progress: number;
  toggle: (song: TitleSummary) => void;
  stop: () => void;
}

let audio: HTMLAudioElement | null = null;

function element(): HTMLAudioElement {
  if (audio) return audio;
  audio = new Audio();
  audio.preload = "auto";
  const set = usePlayer.setState;
  audio.addEventListener("playing", () => set({ status: "playing" }));
  audio.addEventListener("waiting", () => set({ status: "loading" }));
  audio.addEventListener("pause", () => {
    if (usePlayer.getState().status !== "error") set({ status: "paused" });
  });
  audio.addEventListener("timeupdate", () => {
    const a = audio!;
    set({ progress: a.duration > 0 ? a.currentTime / a.duration : 0 });
  });
  audio.addEventListener("ended", () => set({ current: null, status: "paused", progress: 0 }));
  audio.addEventListener("error", () => {
    if (usePlayer.getState().current) set({ status: "error" });
  });
  return audio;
}

export const usePlayer = create<PlayerStore>()((set, get) => ({
  current: null,
  status: "paused",
  progress: 0,
  toggle: (song) => {
    const a = element();
    const { current, status } = get();
    if (current?.key === song.key && status !== "error") {
      if (a.paused) void a.play().catch(() => set({ status: "error" }));
      else a.pause();
      return;
    }
    const { key, id, title, subtitle, posterPath } = song;
    set({ current: { key, id, title, subtitle, posterPath }, status: "loading", progress: 0 });
    a.src = `/api/songs/preview/${id}`;
    void a.play().catch((e: unknown) => {
      // AbortError = another clip was started before this one loaded; not a failure.
      if (!(e instanceof DOMException && e.name === "AbortError")) set({ status: "error" });
    });
  },
  stop: () => {
    audio?.pause();
    if (audio) audio.removeAttribute("src");
    set({ current: null, status: "paused", progress: 0 });
  },
}));

/** Is this song the one loaded in the player, and is it playing? */
export function usePlaying(key: TitleKey): { active: boolean; playing: boolean; loading: boolean; error: boolean; progress: number } {
  return usePlayer(
    useShallow((s) => {
    const active = s.current?.key === key;
    return active
      ? { active, playing: s.status === "playing", loading: s.status === "loading", error: s.status === "error", progress: s.progress }
      : INACTIVE;
    }),
  );
}
const INACTIVE = { active: false, playing: false, loading: false, error: false, progress: 0 };

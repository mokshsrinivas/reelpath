"use client";

import { useEffect, useRef } from "react";
import { posterUrl } from "@/lib/images";
import type { TitleSummary } from "@/lib/types";
import { PlaylistCover } from "./PlaylistCover";

/** The decision path. Earlier steps are clickable (jump back = truncate + recompute). */
export function Breadcrumb({
  path,
  onJump,
  seedCount = 1,
}: {
  path: TitleSummary[];
  onJump: (index: number) => void;
  /** A starting playlist's songs are shown as one "Playlist" step. */
  seedCount?: number;
}) {
  const endRef = useRef<HTMLLIElement>(null);
  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth", inline: "end", block: "nearest" });
  }, [path.length]);

  return (
    <nav aria-label="Your path" className="min-w-0 flex-1 overflow-x-auto [scrollbar-width:none]">
      <ol className="flex items-center gap-1 py-1">
        {path.map((t, i) => {
          if (i < seedCount - 1) return null; // folded into the playlist step
          const isPlaylist = seedCount > 1 && i === seedCount - 1;
          const current = i === path.length - 1;
          const src = posterUrl(t.posterPath, "w92");
          const label = isPlaylist ? `Playlist · ${seedCount}` : t.title;
          return (
            <li key={t.key} ref={current ? endRef : undefined} className="flex shrink-0 items-center gap-1">
              {i > seedCount - 1 && (
                <svg aria-hidden viewBox="0 0 16 16" className="size-3.5 text-muted/60" fill="none" stroke="currentColor" strokeWidth={1.75}>
                  <path d="m6 4 4 4-4 4" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              )}
              <button
                type="button"
                disabled={current}
                onClick={() => onJump(i)}
                title={
                  isPlaylist
                    ? path.slice(0, seedCount).map((p) => p.title).join(", ")
                    : current
                      ? "Current pick"
                      : `Jump back to ${t.title}`
                }
                className={`flex items-center gap-2 rounded-full py-1 pl-1 pr-3 text-xs transition ${
                  current
                    ? "bg-accent/15 text-foreground ring-1 ring-accent/40"
                    : "text-muted hover:bg-surface-2 hover:text-foreground"
                }`}
              >
                {isPlaylist ? (
                  <PlaylistCover songs={path.slice(0, seedCount)} className="size-6 !rounded-full" />
                ) : src ? (
                  <img src={src} alt="" className="size-6 rounded-full object-cover object-top ring-1 ring-white/10" />
                ) : (
                  <span className="size-6 rounded-full bg-surface-2" />
                )}
                <span className="max-w-[10rem] truncate">{label}</span>
              </button>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}

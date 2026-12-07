import { posterUrl } from "@/lib/images";
import type { TitleSummary } from "@/lib/types";

/** 2×2 mosaic of a playlist's covers (fewer songs repeat to fill the grid). */
export function PlaylistCover({ songs, className = "size-24" }: { songs: TitleSummary[]; className?: string }) {
  const covers = songs.map((s) => posterUrl(s.posterPath, "w185")).filter((c): c is string => !!c);
  const four = covers.length ? [0, 1, 2, 3].map((i) => covers[i % covers.length]) : [];
  return (
    <div className={`grid shrink-0 grid-cols-2 overflow-hidden rounded-xl bg-surface-2 ring-1 ring-white/10 ${className}`}>
      {four.map((src, i) => (
        <img key={i} src={src} alt="" className="size-full object-cover" />
      ))}
    </div>
  );
}

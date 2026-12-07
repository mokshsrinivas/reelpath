import type { MediaType } from "@/lib/types";

const STYLE: Record<MediaType, { label: string; cls: string }> = {
  movie: { label: "Movie", cls: "bg-accent/10 text-accent ring-accent/30" },
  tv: { label: "TV", cls: "bg-accent-2/10 text-accent-2 ring-accent-2/30" },
  song: { label: "Song", cls: "bg-amber-300/10 text-amber-200 ring-amber-300/30" },
};

export function MediaBadge({ type, className = "" }: { type: MediaType; className?: string }) {
  const { label, cls } = STYLE[type];
  return (
    <span
      className={`inline-flex items-center rounded-full px-1.5 py-px text-[10px] font-semibold uppercase tracking-wider ring-1 ring-inset ${cls} ${className}`}
    >
      {label}
    </span>
  );
}

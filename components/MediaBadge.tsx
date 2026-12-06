import type { MediaType } from "@/lib/types";

export function MediaBadge({ type, className = "" }: { type: MediaType; className?: string }) {
  const isTv = type === "tv";
  return (
    <span
      className={`inline-flex items-center rounded-full px-1.5 py-px text-[10px] font-semibold uppercase tracking-wider ring-1 ring-inset ${
        isTv ? "bg-accent-2/10 text-accent-2 ring-accent-2/30" : "bg-accent/10 text-accent ring-accent/30"
      } ${className}`}
    >
      {isTv ? "TV" : "Movie"}
    </span>
  );
}

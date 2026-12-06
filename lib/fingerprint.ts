import type { Title } from "./types";

const MAX_KEYWORDS = 20;
const MAX_OVERVIEW_CHARS = 700;

/**
 * Text "fingerprint" that gets embedded for each title:
 * `{title} ({year}, {Movie|TV}). Genres: … Keywords: … Director/Creator: … Cast: … Overview: …`
 */
export function fingerprint(t: Title): string {
  const kind = t.mediaType === "tv" ? "TV series" : "Movie";
  const head = `${t.title} (${[t.year, kind].filter(Boolean).join(", ")}).`;
  const parts = [
    head,
    t.genres.length ? `Genres: ${t.genres.join(", ")}.` : "",
    t.keywords.length ? `Keywords: ${t.keywords.slice(0, MAX_KEYWORDS).join(", ")}.` : "",
    t.creators.length ? `${t.mediaType === "tv" ? "Creator" : "Director"}: ${t.creators.join(", ")}.` : "",
    t.cast.length ? `Cast: ${t.cast.join(", ")}.` : "",
    t.overview ? `Overview: ${truncate(t.overview, MAX_OVERVIEW_CHARS)}` : "",
  ];
  return parts.filter(Boolean).join(" ");
}

function truncate(s: string, n: number): string {
  return s.length <= n ? s : s.slice(0, n - 1).trimEnd() + "…";
}

/** Shared types. Safe to import from client and server. */

export type MediaType = "movie" | "tv";

/** Composite key so movie and TV ids never collide, e.g. "movie:603" or "tv:1396". */
export type TitleKey = `${MediaType}:${number}`;

/** Lightweight title, as returned by search and candidate lists. */
export interface TitleSummary {
  key: TitleKey;
  id: number;
  mediaType: MediaType;
  title: string;
  year: number | null;
  posterPath: string | null;
  overview: string;
  voteAverage: number;
  voteCount: number;
  popularity: number;
}

export interface Provider {
  id: number;
  name: string;
  logoPath: string | null;
}

export interface WatchProviders {
  region: string;
  /** TMDB's JustWatch-backed page for this title. */
  link: string | null;
  flatrate: Provider[];
  free: Provider[];
  ads: Provider[];
  rent: Provider[];
  buy: Provider[];
}

/** Full title with everything the scorer and UI need. */
export interface Title extends TitleSummary {
  genres: string[];
  keywords: string[];
  /** Movie runtime, or typical episode runtime for TV (minutes). */
  runtime: number | null;
  seasonCount: number | null;
  episodeCount: number | null;
  originalLanguage: string;
  /** Director(s) for movies, creator(s) for TV. */
  creators: string[];
  /** Top 5 billed cast. */
  cast: string[];
  tagline: string | null;
  backdropPath: string | null;
  providers: WatchProviders | null;
}

/** A candidate in a round, with its confidence score. */
export interface ScoredTitle extends Title {
  score: number;
  components: { similarity: number; tmdb: number; quality: number };
  wildcard?: boolean;
  reason?: string;
}

export interface RoundResult {
  /** Path signature this round was computed for (keys joined by ","). */
  pathSig: string;
  /** "embeddings" normally; "keywords" when Gemini is unavailable. */
  mode: "embeddings" | "keywords";
  center: Title;
  /** Top matches first (best → worst), then wildcards. */
  candidates: ScoredTitle[];
}

export function parseTitleKey(raw: string): { mediaType: MediaType; id: number } | null {
  const m = /^(movie|tv):(\d{1,10})$/.exec(raw);
  if (!m) return null;
  return { mediaType: m[1] as MediaType, id: Number(m[2]) };
}

export function makeTitleKey(mediaType: MediaType, id: number): TitleKey {
  return `${mediaType}:${id}`;
}

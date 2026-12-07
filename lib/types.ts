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
  /** TMDB keyword ids (for /discover across media types). */
  keywordIds: number[];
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
  /** Best YouTube trailer from TMDB, if any. */
  trailer: Trailer | null;
}

export interface Trailer {
  youtubeKey: string;
  name: string;
}

/** A candidate in a round, with its confidence score. */
export interface ScoredTitle extends Title {
  score: number;
  /** Each 0..1; `llm` is Gemini's integer adjustment (−10..10) when the rerank ran. */
  components: { similarity: number; tmdb: number; quality: number; llm?: number };
  wildcard?: boolean;
  /** Gemini's short "why this fits" (present when the rerank ran). */
  reason?: string;
}

export interface RoundResult {
  /** Signature of the request this round answers: see roundSig() in lib/session.ts. */
  pathSig: string;
  /** "embeddings" normally; "keywords" when Gemini is unavailable. */
  mode: "embeddings" | "keywords";
  center: Title;
  /** Top matches first (best → worst), then wildcards. */
  candidates: ScoredTitle[];
  /** True when Gemini reranked this round and wrote the reasons. */
  llm: boolean;
  /** One-sentence read of the user's taste so far (from the rerank). */
  summary?: string;
}

export function parseTitleKey(raw: string): { mediaType: MediaType; id: number } | null {
  const m = /^(movie|tv):(\d{1,10})$/.exec(raw);
  if (!m) return null;
  return { mediaType: m[1] as MediaType, id: Number(m[2]) };
}

export function makeTitleKey(mediaType: MediaType, id: number): TitleKey {
  return `${mediaType}:${id}`;
}

/** Shared types. Safe to import from client and server. */

export type MediaType = "movie" | "tv" | "song";
/** The TMDB kinds (everything except songs, which come from Deezer). */
export type ScreenType = "movie" | "tv";
/** A session is all screen titles (movies + TV) or all songs, decided by its seed. */
export type Kind = "screen" | "song";

/** Composite key so ids never collide, e.g. "movie:603", "tv:1396" or "song:75812668" (Deezer track id). */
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
  /** Songs: the artist name (shown under the title). */
  subtitle?: string;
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
  /** Songs only: Deezer metadata and Gemini's listening notes. */
  song?: SongInfo;
}

/** What Gemini heard in a song's 30-second preview. Every field is about the sound, not the song's reputation. */
export interface SongAnalysis {
  tempoBpm: number;
  key: string;
  /** 0..1 */
  energy: number;
  /** 0..1, sad → happy */
  valence: number;
  danceability: number;
  acousticness: number;
  instruments: string[];
  vocals: string;
  production: string;
  genres: string[];
  moods: string[];
  /** One or two sentences: the feeling or scene the music evokes. */
  evokes: string;
}

export interface SongInfo {
  artist: string;
  artistId: number;
  album: string;
  durationSec: number;
  /** Deezer popularity rank (bigger = more popular; ~1M for big hits). */
  rank: number;
  link: string;
  explicit: boolean;
  hasPreview: boolean;
  /** null when there is no preview or Gemini couldn't listen to it. */
  analysis: SongAnalysis | null;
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
  /** Set when this round's center is a starting playlist: its songs (the center is a stand-in titled "Your playlist"). */
  playlist?: Title[];
}

export function parseTitleKey(raw: string): { mediaType: MediaType; id: number } | null {
  const m = /^(movie|tv|song):(\d{1,12})$/.exec(raw);
  if (!m) return null;
  return { mediaType: m[1] as MediaType, id: Number(m[2]) };
}

/** Only movie/TV keys (for TMDB lookups). */
export function parseScreenKey(raw: string): { mediaType: ScreenType; id: number } | null {
  const p = parseTitleKey(raw);
  return p && p.mediaType !== "song" ? (p as { mediaType: ScreenType; id: number }) : null;
}

/** Matches any valid key; use in zod schemas. */
export const TITLE_KEY_RE = /^(movie|tv|song):\d{1,12}$/;

export const kindOf = (t: { mediaType: MediaType } | TitleKey): Kind =>
  (typeof t === "string" ? t.startsWith("song:") : t.mediaType === "song") ? "song" : "screen";

export function makeTitleKey(mediaType: MediaType, id: number): TitleKey {
  return `${mediaType}:${id}`;
}

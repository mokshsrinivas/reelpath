/** Tunable constants. Safe to import anywhere. */

/** Candidates with fewer TMDB votes than this are treated as junk. */
export const MIN_VOTE_COUNT = 50;

/** Region for watch providers (ISO 3166-1). */
export const WATCH_REGION = "US";

/** Max concurrent outbound TMDB requests (TMDB allows ~50 req/s; stay polite). */
export const TMDB_CONCURRENCY = 6;

/** Cache lifetimes, in seconds. */
export const TTL = {
  search: 60 * 60 * 24, // 1 day
  details: 60 * 60 * 24 * 7, // 1 week
  candidates: 60 * 60 * 24 * 3, // 3 days
} as const;

/** Candidate pool comes from TMDB recs + similar of the last N path titles. */
export const POOL_SOURCE_TITLES = 3;
/** tmdbSignal is counted over the last N path titles (bounds API calls on long paths). */
export const SIGNAL_WINDOW = 8;
/** Pool is pre-ranked cheaply, then only the top N get full details fetched and scored. */
export const MAX_SCORED_CANDIDATES = 40;
/** If filters leave fewer candidates than this, top up from TMDB /discover by the path's keywords. */
export const DISCOVER_MIN_POOL = 20;
/** Nodes shown around the center each round: top matches + exploration wildcards. */
export const TOP_PER_ROUND = 8;
export const WILDCARDS_PER_ROUND = 2;
/** Negative signal uses skips from at most this many recent completed rounds. */
export const NEGATIVE_ROUNDS = 4;

/** Gemini text generation for rerank + reasons (override with GEMINI_CHAT_MODEL). */
export const LLM = {
  model: "gemini-3.5-flash-lite",
  timeoutMs: 12_000,
  cacheTtlSeconds: 60 * 60 * 24 * 7,
} as const;

/** Songs mode: most songs a starting playlist can hold. */
export const MAX_PLAYLIST = 10;

/** Max length of the "what you like about it" text. */
export const MAX_INTENT_CHARS = 300;

/** Gemini embeddings (override the model with GEMINI_EMBED_MODEL). */
export const EMBEDDING = {
  model: "gemini-embedding-2",
  dimensions: 768,
} as const;

/**
 * Paid-tier Gemini prices in USD per 1M tokens (standard tier, Dec 2026, ai.google.dev/gemini-api/docs/pricing),
 * used only to estimate cost in the usage log. Thinking tokens bill as output.
 */
export const GEMINI_PRICES: Record<string, { input: number; output: number; audioInput?: number }> = {
  "gemini-3.5-flash-lite": { input: 0.3, output: 2.5 },
  "gemini-embedding-2": { input: 0.2, output: 0, audioInput: 6.5 },
  "gemini-embedding-001": { input: 0.15, output: 0 },
};

/** Autocomplete */
export const SEARCH_MIN_CHARS = 2;
export const SEARCH_MAX_RESULTS = 8;

/** Songs mode (Deezer + Gemini listening to 30-second previews). */
export const SONGS = {
  deezerConcurrency: 5,
  ttl: {
    search: 60 * 60 * 24, // 1 day
    track: 60 * 60 * 24 * 30, // 30 days (metadata only)
    lists: 60 * 60 * 24 * 3, // 3 days
    preview: 60 * 10, // 10 min (Deezer signs preview URLs for ~15)
    analysis: 60 * 60 * 24 * 365 * 10, // forever: a recording doesn't change
  },
  radioLimit: 40,
  relatedArtists: 8,
  /** Top tracks taken from each related artist / from the center's own artist. */
  relatedArtistTracks: 3,
  sameArtistTracks: 6,
  /** Pool is pre-ranked, then only this many get listened to + scored. */
  maxScored: 24,
  /**
   * Clips per Gemini request; requests run in parallel. Measured Dec 2026 on
   * gemini-3.5-flash-lite: latency grows ~linearly with clips per request
   * (1 clip ≈ 4–8 s, 8 clips ≈ 54 s; 8 single-clip requests in parallel ≈ 11 s).
   * But the free tier allows 15 requests/minute and 500/day, so one clip per
   * request (24 requests for a cold round) hits the limits. 3 per request keeps a
   * cold round to ~8 requests at roughly 15–25 s.
   */
  clipsPerRequest: 3,
  analysisConcurrency: 8,
  analysisTimeoutMs: 30_000,
  /** At most this many songs by one artist per round (keeps the network about sound, not one discography). */
  maxPerArtist: 2,
  /** Every songs round shows at least this many songs (the pool is widened until it can). */
  minRecs: 5,
  /** A playlist's songs each feed the pool; beyond this many, only the first ones do (bounds Deezer calls). */
  playlistSources: 6,
} as const;

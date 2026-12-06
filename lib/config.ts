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

/** Max length of the "what you like about it" text. */
export const MAX_INTENT_CHARS = 300;

/** Gemini embeddings (override the model with GEMINI_EMBED_MODEL). */
export const EMBEDDING = {
  model: "gemini-embedding-2",
  dimensions: 768,
} as const;

/** Autocomplete */
export const SEARCH_MIN_CHARS = 2;
export const SEARCH_MAX_RESULTS = 8;

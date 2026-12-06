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
/** Nodes shown around the center each round. */
export const NODES_PER_ROUND = 10;

/** Autocomplete */
export const SEARCH_MIN_CHARS = 2;
export const SEARCH_MAX_RESULTS = 8;

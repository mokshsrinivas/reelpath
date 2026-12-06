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

/** Autocomplete */
export const SEARCH_MIN_CHARS = 2;
export const SEARCH_MAX_RESULTS = 8;

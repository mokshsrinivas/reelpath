/**
 * Pure scoring logic. No I/O, so it is fully unit-testable.
 *
 * Phase 2 score (content features + TMDB co-occurrence only):
 *
 *   content = recency-weighted mean over path titles p of
 *             0.35 * J(genres_c, genres_p) + 0.65 * √J(keywords_c, keywords_p)
 *
 *   tmdb    = recency-weighted mean over the recent path window of how strongly
 *             p's TMDB lists include c: 1.0 at the top of /recommendations, fading
 *             to 0.5 at the bottom; /similar counts 0.6× (it is genre-matched and noisy).
 *
 *   raw     = 0.7 * content + 0.3 * tmdb                                 ∈ [0, 1]
 *   score   = calibrate(raw)                                             ∈ [0, 100]
 *
 * Why √ on keyword Jaccard: TMDB keyword sets are large and specific, so raw
 * Jaccard rarely exceeds ~0.15 even for sequels; √ spreads that range out so
 * keywords aren't drowned by the 2–3 genre labels.
 *
 * Why rank-aware tmdb: with a plain "fraction of path titles that list c", every
 * candidate at depth 1 scores 1.0 (they all came from the seed), which is noise.
 *
 * Honesty: every term is a normalized weighted mean, so path length alone cannot
 * raise a score. There is deliberately no depth bonus. Scores rise only when
 * candidates agree with more of your picks.
 */

import type { TitleKey } from "./types";

/** Each earlier pick counts 0.75× the one after it; the latest pick weighs 1. */
export const RECENCY_DECAY = 0.75;

export const CONTENT_WEIGHTS = { genres: 0.35, keywords: 0.65 } as const;
export const PHASE2_WEIGHTS = { content: 0.7, tmdb: 0.3 } as const;
/** /similar is TMDB's genre/keyword matcher; trust it less than /recommendations. */
export const SIMILAR_LIST_WEIGHT = 0.6;

/**
 * Logistic calibration raw → 0..100 with fixed constants (not fitted per round),
 * so a given raw value always maps to the same score. Tuned on real TMDB rounds;
 * see README "How the scoring works".
 */
export const CALIBRATION = { midpoint: 0.42, steepness: 10 } as const;

/** Minimal feature view of a title for content similarity. */
export interface FeatureTitle {
  key: TitleKey;
  genres: string[];
  keywords: string[];
}

/** One path title's TMDB lists, best first. */
export interface RelatedLists {
  recommendations: TitleKey[];
  similar: TitleKey[];
}

export interface ScoreComponents {
  content: number;
  tmdb: number;
}

export interface Scored {
  key: TitleKey;
  raw: number;
  score: number;
  components: ScoreComponents;
}

/* ---------- Building blocks ---------- */

/** Weights for a path of length n: [..., 0.75², 0.75, 1] (oldest first). */
export function recencyWeights(n: number, decay = RECENCY_DECAY): number[] {
  return Array.from({ length: n }, (_, i) => decay ** (n - 1 - i));
}

/** Σ wᵢ·xᵢ / Σ wᵢ with recency weights aligned to the end of the list. */
export function recencyMean(values: number[]): number {
  if (values.length === 0) return 0;
  const w = recencyWeights(values.length);
  const total = w.reduce((s, x) => s + x, 0);
  return values.reduce((s, v, i) => s + w[i] * v, 0) / total;
}

function norm(s: string): string {
  return s.trim().toLowerCase();
}

export function jaccard(a: Iterable<string>, b: Iterable<string>): number {
  const A = new Set(Array.from(a, norm));
  const B = new Set(Array.from(b, norm));
  if (A.size === 0 && B.size === 0) return 0;
  let inter = 0;
  for (const x of A) if (B.has(x)) inter++;
  return inter / (A.size + B.size - inter);
}

export function pairSimilarity(a: FeatureTitle, b: FeatureTitle): number {
  return (
    CONTENT_WEIGHTS.genres * jaccard(a.genres, b.genres) +
    CONTENT_WEIGHTS.keywords * Math.sqrt(jaccard(a.keywords, b.keywords))
  );
}

/** Recency-weighted mean similarity of a candidate to every title in the path. */
export function contentSimilarity(candidate: FeatureTitle, path: FeatureTitle[]): number {
  return recencyMean(path.map((p) => pairSimilarity(candidate, p)));
}

/** 1.0 at the top of a list, fading linearly to 0.5 at the bottom; 0 if absent. */
export function rankStrength(key: TitleKey, list: TitleKey[]): number {
  const i = list.indexOf(key);
  if (i < 0) return 0;
  return 1 - 0.5 * (list.length > 1 ? i / (list.length - 1) : 0);
}

/** How strongly one path title's TMDB lists vouch for the candidate, in [0, 1]. */
export function listStrength(key: TitleKey, lists: RelatedLists): number {
  return Math.max(
    rankStrength(key, lists.recommendations),
    SIMILAR_LIST_WEIGHT * rankStrength(key, lists.similar),
  );
}

/** Recency-weighted agreement of the recent path's TMDB lists, in [0, 1]. */
export function tmdbSignal(key: TitleKey, window: RelatedLists[]): number {
  return recencyMean(window.map((l) => listStrength(key, l)));
}

export function calibrate(raw: number): number {
  const { midpoint, steepness } = CALIBRATION;
  const s = 100 / (1 + Math.exp(-steepness * (raw - midpoint)));
  return Math.round(Math.min(100, Math.max(0, s)));
}

function clamp01(x: number): number {
  return Number.isFinite(x) ? Math.min(1, Math.max(0, x)) : 0;
}

/* ---------- Scoring ---------- */

/**
 * Score candidates against the path.
 * @param window TMDB lists for the most recent path titles (oldest first)
 */
export function scoreCandidates(path: FeatureTitle[], candidates: FeatureTitle[], window: RelatedLists[]): Scored[] {
  return candidates
    .map((c) => {
      const content = clamp01(contentSimilarity(c, path));
      const tmdb = clamp01(tmdbSignal(c.key, window));
      const raw = clamp01(PHASE2_WEIGHTS.content * content + PHASE2_WEIGHTS.tmdb * tmdb);
      return { key: c.key, raw, score: calibrate(raw), components: { content, tmdb } };
    })
    .sort((a, b) => b.raw - a.raw || a.key.localeCompare(b.key));
}

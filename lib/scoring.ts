/**
 * Pure scoring logic. No I/O, so it is fully unit-testable.
 *
 *   profile    = normalize( Σ wᵢ·vᵢ  −  Σ negatives )      (path embeddings, recency-weighted;
 *                negatives = skipped titles minus what they share with that round's pick)
 *   similarity = map cosine(profile, candidate) into [0,1] with a fixed floor/ceiling
 *   tmdb       = recency-weighted, rank-aware agreement of recent picks' TMDB lists
 *   quality    = vote average (5→0 … 8.5→1) × confidence from log(vote count)
 *   raw        = 0.65·similarity + 0.20·tmdb + 0.15·quality                 ∈ [0, 1]
 *   score      = fixed logistic calibration of raw                           ∈ [0, 100]
 *
 * Without embeddings (no Gemini key, or the API fails) `similarity` falls back to
 * genre/keyword Jaccard overlap with the path, and the negative signal is skipped.
 *
 * Honesty: every term is a normalized weighted mean or a fixed mapping, so path
 * length alone cannot raise a score, and there is deliberately no depth bonus.
 * Scores rise only when the profile gets more specific (consistent picks pull the
 * profile toward one region, so on-theme candidates sit closer to it).
 */

import type { TitleKey } from "./types";
import { cosine, dot, normalize, weightedSum, type Vec } from "./vectors";

/* ---------- Constants ---------- */

/** Each earlier pick counts 0.75× the one after it; the latest pick weighs 1. */
export const RECENCY_DECAY = 0.75;

export const WEIGHTS = { similarity: 0.65, tmdb: 0.2, quality: 0.15 } as const;

/**
 * Negative signal: each title shown but not picked in a round pulls the profile
 * away by 0.15 × (that round's pick weight), along the part of the skipped title
 * that differs from the pick. Capped per round at 0.3 × pick weight: with 9 skips
 * a round, uncapped skips (1.35) would outweigh the pick itself.
 */
export const NEGATIVE = { perTitle: 0.15, perRoundCap: 0.3 } as const;

/**
 * How far the user's stated likes ("why you like it") tilt the profile: the
 * profile rotates toward the intent's new direction by atan(0.2) ≈ 11°. Small on
 * purpose: on-theme titles sit only ~25–45° from the profile, so bigger tilts
 * would swamp the path. The tilt is re-centered per round (see scoreRound) so it
 * reorders candidates without raising them all. Checked on real rounds; see README.
 */
export const INTENT_STRENGTH = 0.2;

/**
 * Explicit "Not for me": much stronger than a passive skip. Each disliked title
 * pulls the profile away from what it has that the profile doesn't (its component
 * orthogonal to the profile) with weight 0.5 relative to the unit profile; all
 * dislikes together are capped at 1.0. Like the intent, the effect is re-centered
 * (see embeddingCosines): it reorders candidates rather than deflating them all.
 */
export const DISLIKE = { perTitle: 0.5, cap: 1.0 } as const;

/**
 * cosine → [0,1]. Gemini embeddings of any two film fingerprints sit well above 0,
 * so raw cosine is mapped linearly from FLOOR (≈ unrelated titles) to CEIL (≈ near-duplicates).
 * Measured Dec 2026 on gemini-embedding-2 @ 768-d: unrelated titles median 0.72,
 * a seed's own top recs median 0.785, sequels ~0.91 (see README).
 */
export const COSINE_RANGE = { floor: 0.7, ceil: 0.9 } as const;

/** Fixed logistic calibrations raw → 0..100 (never fitted per round). */
export const CALIBRATION = {
  embeddings: { midpoint: 0.45, steepness: 8 },
  keywords: { midpoint: 0.45, steepness: 10 },
} as const;

export type ScoreMode = keyof typeof CALIBRATION;

/** /similar is TMDB's genre/keyword matcher; trust it less than /recommendations. */
export const SIMILAR_LIST_WEIGHT = 0.6;
export const CONTENT_WEIGHTS = { genres: 0.35, keywords: 0.65 } as const;

/** Wildcards must be at least this good (quality prior) and not unrelated. */
export const WILDCARD = { minQuality: 0.45, minSimilarity: 0.2 } as const;

/* ---------- Types ---------- */

export interface FeatureTitle {
  key: TitleKey;
  genres: string[];
  keywords: string[];
}

export interface CandidateInput extends FeatureTitle {
  voteAverage: number;
  voteCount: number;
}

/** One path title's TMDB lists, best first. */
export interface RelatedLists {
  recommendations: TitleKey[];
  similar: TitleKey[];
}

/** A title skipped in round `round` (i.e. while path[round] was the center). */
export interface NegativeSignal {
  vec: Vec;
  round: number;
}

export interface ScoreComponents {
  similarity: number;
  tmdb: number;
  quality: number;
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

/** v minus its projection onto unit vector u (the part of v that u doesn't explain). */
export function rejectFrom(v: Vec, u: Vec): Float32Array {
  const d = dot(v, u);
  const out = new Float32Array(v.length);
  for (let i = 0; i < v.length; i++) out[i] = v[i] - d * u[i];
  return out;
}

export function clamp01(x: number): number {
  return Number.isFinite(x) ? Math.min(1, Math.max(0, x)) : 0;
}

/**
 * Taste profile: recency-weighted sum of path embeddings minus a small,
 * recency-decayed pull away from titles that were shown and passed over.
 */
export function tasteProfile(
  pathVecs: Vec[],
  negatives: NegativeSignal[] = [],
  intentVec?: Vec,
  dislikes: Vec[] = [],
): Float32Array {
  const n = pathVecs.length;
  if (n === 0) return new Float32Array(0);
  const dims = pathVecs[0].length;
  const w = recencyWeights(n);
  const items = pathVecs.map((vec, i) => ({ vec, weight: w[i] }));

  const byRound = new Map<number, Vec[]>();
  for (const neg of negatives) {
    // A skip in round r happened alongside the pick path[r+1]; it inherits that pick's weight.
    if (neg.round < 0 || neg.round + 1 >= n) continue;
    byRound.set(neg.round, [...(byRound.get(neg.round) ?? []), neg.vec]);
  }
  for (const [round, vecs] of byRound) {
    const pick = normalize(pathVecs[round + 1]);
    const pickWeight = w[round + 1];
    const each = Math.min(NEGATIVE.perTitle, NEGATIVE.perRoundCap / vecs.length) * pickWeight;
    // Subtract only what the skipped title has that the pick doesn't (its component
    // orthogonal to the pick). Skips usually share the pick's genre; penalizing that
    // shared part would push the profile away from the very theme the user chose.
    for (const vec of vecs) items.push({ vec: rejectFrom(normalize(vec), pick), weight: -each });
  }
  let base = normalize(weightedSum(items, dims));

  if (dislikes.length > 0) {
    // "Not for me": push away from what each disliked title adds beyond the current
    // taste. What it shares with the profile (usually the theme you're exploring) stays.
    const each = Math.min(DISLIKE.perTitle, DISLIKE.cap / dislikes.length);
    const pulls = dislikes.map((d) => ({ vec: rejectFrom(normalize(d), base), weight: -each }));
    base = normalize(weightedSum([{ vec: base, weight: 1 }, ...pulls], dims));
  }
  if (!intentVec) return base;

  // Stated likes tilt the profile toward what they add beyond the path (their
  // component orthogonal to it), by a fixed small angle: atan(INTENT_STRENGTH).
  const extra = normalize(rejectFrom(normalize(intentVec), base));
  return normalize(weightedSum([{ vec: base, weight: 1 }, { vec: extra, weight: INTENT_STRENGTH }], dims));
}

export function similarityFromCosine(cos: number, range: { floor: number; ceil: number } = COSINE_RANGE): number {
  const { floor, ceil } = range;
  return clamp01((cos - floor) / (ceil - floor));
}

/** Vote average 5 → 0, 8.5 → 1, scaled by confidence (log10 votes, full at 10k). */
export function qualityPrior(voteAverage: number, voteCount: number): number {
  const rating = clamp01((voteAverage - 5) / 3.5);
  const confidence = clamp01(Math.log10(Math.max(0, voteCount) + 1) / 4);
  return rating * confidence;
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

/** Fallback similarity: genre + √keyword Jaccard, recency-weighted over the path. */
export function contentSimilarity(candidate: FeatureTitle, path: FeatureTitle[]): number {
  return recencyMean(
    path.map(
      (p) =>
        CONTENT_WEIGHTS.genres * jaccard(candidate.genres, p.genres) +
        CONTENT_WEIGHTS.keywords * Math.sqrt(jaccard(candidate.keywords, p.keywords)),
    ),
  );
}

/** 1.0 at the top of a list, fading linearly to 0.5 at the bottom; 0 if absent. */
export function rankStrength(key: TitleKey, list: TitleKey[]): number {
  const i = list.indexOf(key);
  if (i < 0) return 0;
  return 1 - 0.5 * (list.length > 1 ? i / (list.length - 1) : 0);
}

export function listStrength(key: TitleKey, lists: RelatedLists): number {
  return Math.max(rankStrength(key, lists.recommendations), SIMILAR_LIST_WEIGHT * rankStrength(key, lists.similar));
}

/** Recency-weighted agreement of the recent path's TMDB lists, in [0, 1]. */
export function tmdbSignal(key: TitleKey, window: RelatedLists[]): number {
  return recencyMean(window.map((l) => listStrength(key, l)));
}

export function calibrate(raw: number, mode: ScoreMode = "embeddings"): number {
  const { midpoint, steepness } = CALIBRATION[mode];
  const s = 100 / (1 + Math.exp(-steepness * (raw - midpoint)));
  return Math.round(Math.min(100, Math.max(0, s)));
}

/* ---------- Scoring ---------- */

export interface RoundInputs {
  path: FeatureTitle[];
  candidates: CandidateInput[];
  /** TMDB lists for the most recent path titles (oldest first). */
  window: RelatedLists[];
  /** Embedding mode: one vector per path title, and per candidate (by key). */
  embeddings?: {
    path: Vec[];
    candidates: Map<TitleKey, Vec>;
    negatives?: NegativeSignal[];
    /** Embedding of what the user said they like, if any. */
    intent?: Vec;
    /** Titles the user marked "Not for me". */
    dislikes?: Vec[];
  };
  /** Override the quality prior per candidate (songs use Deezer popularity instead of votes). */
  quality?: Map<TitleKey, number>;
  /** Without embeddings: similarity per candidate instead of genre/keyword overlap (songs compare listening notes). */
  fallbackSimilarity?: (c: CandidateInput) => number;
  /** With embeddings: mix in another similarity, `weight` of it (songs blend in their listening-notes match). */
  similarityBlend?: { weight: number; fn: (c: CandidateInput) => number };
  /** Override the cosine → similarity mapping (songs' embeddings sit in a different range). */
  cosineRange?: { floor: number; ceil: number };
}

export function scoreRound({
  path,
  candidates,
  window,
  embeddings,
  quality: qualityOverride,
  cosineRange,
  fallbackSimilarity,
  similarityBlend,
}: RoundInputs): { mode: ScoreMode; scored: Scored[] } {
  const mode: ScoreMode = embeddings ? "embeddings" : "keywords";
  const cosines = embeddings ? embeddingCosines(candidates, embeddings) : new Map<TitleKey, number>();

  const scored = candidates
    .map((c) => {
      const cos = cosines.get(c.key);
      const similarity =
        cos != null
          ? similarityBlend
            ? (1 - similarityBlend.weight) * similarityFromCosine(cos, cosineRange) + similarityBlend.weight * clamp01(similarityBlend.fn(c))
            : similarityFromCosine(cos, cosineRange)
          : clamp01(fallbackSimilarity ? fallbackSimilarity(c) : contentSimilarity(c, path));
      const tmdb = clamp01(tmdbSignal(c.key, window));
      const quality = qualityOverride?.get(c.key) ?? qualityPrior(c.voteAverage, c.voteCount);
      const raw = clamp01(WEIGHTS.similarity * similarity + WEIGHTS.tmdb * tmdb + WEIGHTS.quality * quality);
      return { key: c.key, raw, score: calibrate(raw, mode), components: { similarity, tmdb, quality } };
    })
    .sort((a, b) => b.raw - a.raw || a.key.localeCompare(b.key));

  return { mode, scored };
}

/**
 * Cosine of each candidate to the taste profile. With stated likes or dislikes, the
 * cosines come from the steered profile but are shifted so their mean matches the
 * unsteered profile's (dislikes rotate the profile, which would otherwise lower
 * every score a little). For stated likes: any intent text shares a generic "a film I'd watch" direction with
 * every candidate, and that alone would lift all scores (measured: +8 confidence
 * for both "philosophical" and "explosions" on The Matrix). The intent should
 * reorder titles, not inflate them.
 */
export function embeddingCosines(
  candidates: { key: TitleKey }[],
  embeddings: NonNullable<RoundInputs["embeddings"]>,
): Map<TitleKey, number> {
  const withVec = candidates.flatMap((c) => {
    const vec = embeddings.candidates.get(c.key);
    return vec ? [{ key: c.key, vec }] : [];
  });
  const base = tasteProfile(embeddings.path, embeddings.negatives);
  const baseCos = withVec.map((c) => cosine(base, c.vec));
  const steered = !!embeddings.intent || (embeddings.dislikes?.length ?? 0) > 0;
  if (!steered || withVec.length === 0) return new Map(withVec.map((c, i) => [c.key, baseCos[i]]));

  const tilted = tasteProfile(embeddings.path, embeddings.negatives, embeddings.intent, embeddings.dislikes);
  const tiltCos = withVec.map((c) => cosine(tilted, c.vec));
  const mean = (xs: number[]) => xs.reduce((s, x) => s + x, 0) / xs.length;
  const shift = mean(baseCos) - mean(tiltCos);
  return new Map(withVec.map((c, i) => [c.key, tiltCos[i] + shift]));
}

/**
 * Pick the round's nodes: the top `nTop` by score, plus `nWild` exploration
 * wildcards from the rest: decent quality, not unrelated, and preferring a
 * primary genre the top picks don't already cover.
 */
export function selectRound<T extends Scored>(
  scored: T[],
  primaryGenre: (key: TitleKey) => string | undefined,
  nTop = 8,
  nWild = 2,
): { top: T[]; wildcards: T[] } {
  const top = scored.slice(0, nTop);
  const rest = scored.slice(nTop);
  if (nWild <= 0 || rest.length === 0) return { top, wildcards: [] };

  const covered = new Set(top.map((s) => primaryGenre(s.key)));
  const eligible = rest.filter(
    (s) => s.components.quality >= WILDCARD.minQuality && s.components.similarity >= WILDCARD.minSimilarity,
  );
  const ranked = eligible
    .map((s) => ({ s, novel: covered.has(primaryGenre(s.key)) ? 0 : 1 }))
    .sort((a, b) => b.novel - a.novel || b.s.components.quality - a.s.components.quality || b.s.raw - a.s.raw);

  const wildcards: T[] = [];
  const usedGenres = new Set<string | undefined>();
  // First pass: distinct primary genres; second pass: fill any remaining slots.
  for (const { s } of ranked) {
    if (wildcards.length >= nWild) break;
    const g = primaryGenre(s.key);
    if (!usedGenres.has(g)) {
      wildcards.push(s);
      usedGenres.add(g);
    }
  }
  for (const { s } of ranked) {
    if (wildcards.length >= nWild) break;
    if (!wildcards.includes(s)) wildcards.push(s);
  }
  // Too few eligible: relax the quality bar, but never show an unrelated title
  // (fewer wildcards beats a junk one).
  for (const s of rest) {
    if (wildcards.length >= nWild) break;
    if (s.components.similarity >= WILDCARD.minSimilarity && !wildcards.includes(s)) wildcards.push(s);
  }
  return { top, wildcards };
}

import { describe, expect, it } from "vitest";
import {
  INTENT_STRENGTH,
  NEGATIVE,
  RECENCY_DECAY,
  SIMILAR_LIST_WEIGHT,
  DISLIKE,
  calibrate,
  contentSimilarity,
  embeddingCosines,
  jaccard,
  listStrength,
  qualityPrior,
  rankStrength,
  recencyWeights,
  scoreRound,
  selectRound,
  similarityFromCosine,
  tasteProfile,
  tmdbSignal,
  type CandidateInput,
  type FeatureTitle,
  type RelatedLists,
  type Scored,
} from "@/lib/scoring";
import type { TitleKey } from "@/lib/types";
import { cosine, magnitude } from "@/lib/vectors";

const k = (n: number) => `movie:${n}` as TitleKey;
const ft = (n: number, genres: string[], keywords: string[]): FeatureTitle => ({ key: k(n), genres, keywords });

/** Unit-ish vectors along axes, so similarities are easy to reason about. */
const X = [1, 0, 0];
const Y = [0, 1, 0];
const Z = [0, 0, 1];

describe("recencyWeights", () => {
  it("latest pick weighs 1, each earlier pick decays by 0.75", () => {
    expect(recencyWeights(3)).toEqual([RECENCY_DECAY ** 2, RECENCY_DECAY, 1]);
    expect(recencyWeights(1)).toEqual([1]);
    expect(recencyWeights(0)).toEqual([]);
  });
});

describe("tasteProfile: weighting and decay", () => {
  it("is unit length", () => {
    expect(magnitude(tasteProfile([X, Y]))).toBeCloseTo(1);
  });

  it("leans toward the most recent pick, but the seed still counts", () => {
    const p = tasteProfile([X, Y]); // seed X (w=0.75), latest Y (w=1)
    expect(cosine(p, Y)).toBeGreaterThan(cosine(p, X));
    expect(cosine(p, X)).toBeGreaterThan(0.5);
    // exact: profile ∝ 0.75·X + 1·Y
    expect(p[0] / p[1]).toBeCloseTo(0.75);
  });

  it("older picks fade geometrically", () => {
    const p = tasteProfile([X, Y, Z, Z]); // weights 0.42, 0.56, 0.75+1
    expect(p[0] / p[1]).toBeCloseTo(RECENCY_DECAY);
  });

  it("consistent picks make the profile more specific than mixed ones", () => {
    const onTheme = [0.95, 0.3, 0];
    const consistent = tasteProfile([X, X, X]);
    const mixed = tasteProfile([Y, Z, X]);
    expect(cosine(consistent, onTheme)).toBeGreaterThan(cosine(mixed, onTheme));
  });
});

describe("tasteProfile: negative signal", () => {
  it("skips pull the profile away from the skipped direction", () => {
    const base = tasteProfile([X, Y]);
    const withSkip = tasteProfile([X, Y], [{ vec: Z, round: 0 }]);
    expect(cosine(withSkip, Z)).toBeLessThan(cosine(base, Z));
    expect(withSkip[2]).toBeLessThan(0);
  });

  it("uses 0.15 × the pick's weight per skip, recency-decayed", () => {
    // path X → Y → X; a skip in round 0 sits alongside pick #1 (weight 0.75)
    const p = tasteProfile([X, Y, X], [{ vec: Z, round: 0 }]);
    const unnormalized = { x: 0.75 ** 2 + 1, y: 0.75, z: -NEGATIVE.perTitle * 0.75 };
    expect(p[2] / p[1]).toBeCloseTo(unnormalized.z / unnormalized.y);
  });

  it("caps a round's total pull so skips can't outweigh the pick", () => {
    const yz = [0, Math.SQRT1_2, Math.SQRT1_2]; // shares Y with the pick, plus something new (Z)
    const nine = Array.from({ length: 9 }, () => ({ vec: yz, round: 0 }));
    const p = tasteProfile([X, Y], nine);
    const totalPull = Math.min(9 * NEGATIVE.perTitle, NEGATIVE.perRoundCap); // × pick weight 1
    expect(p[2] / p[1]).toBeCloseTo((-totalPull * Math.SQRT1_2) / 1);
  });

  it("only penalizes what a skipped title has that the pick doesn't", () => {
    // Skipped a near-twin of the pick (same genre): the shared part is not penalized.
    const p = tasteProfile([X, Y], [{ vec: Y, round: 0 }]);
    expect(Array.from(p)).toEqual(Array.from(tasteProfile([X, Y])));
    // The pick's direction keeps its weight even when every skip leans the same way.
    const yz = [0, 0.8, 0.6];
    const q = tasteProfile([X, Y], Array.from({ length: 9 }, () => ({ vec: yz, round: 0 })));
    expect(q[1] / q[0]).toBeCloseTo(1 / 0.75);
    expect(q[2]).toBeLessThan(0);
  });

  it("ignores skips from the open round or out of range", () => {
    const base = tasteProfile([X, Y]);
    const p = tasteProfile([X, Y], [
      { vec: Z, round: 1 },
      { vec: Z, round: -1 },
    ]);
    expect(Array.from(p)).toEqual(Array.from(base));
  });
});

describe("tasteProfile: stated likes (intent)", () => {
  it("tilts the profile toward what the intent adds, by a fixed small angle", () => {
    const base = tasteProfile([X]);
    const p = tasteProfile([X], [], [0.6, 0.8, 0]); // intent shares X, adds Y
    expect(cosine(p, Y)).toBeGreaterThan(cosine(base, Y));
    expect(Math.atan2(p[1], p[0])).toBeCloseTo(Math.atan(INTENT_STRENGTH));
    expect(magnitude(p)).toBeCloseTo(1);
  });

  it("an intent the path already expresses changes nothing", () => {
    expect(Array.from(tasteProfile([X, X], [], X))).toEqual(Array.from(tasteProfile([X, X])));
  });

  it("reorders candidates without raising the round's mean similarity", () => {
    const cands = new Map<TitleKey, number[]>([
      [k(1), [0.8, 0.6, 0]], // leans toward Y
      [k(2), [0.8, 0, 0.6]], // leans toward Z
      [k(3), [0.9, 0.3, 0.3]],
    ]);
    const keys = [...cands.keys()].map((key) => ({ key }));
    const plain = embeddingCosines(keys, { path: [X], candidates: cands });
    const likesY = embeddingCosines(keys, { path: [X], candidates: cands, intent: [0.5, 0.8, 0.3] });
    const mean = (m: Map<TitleKey, number>) => [...m.values()].reduce((s, x) => s + x, 0) / m.size;
    expect(mean(likesY)).toBeCloseTo(mean(plain));
    expect(plain.get(k(1))).toBeCloseTo(plain.get(k(2))!);
    expect(likesY.get(k(1))!).toBeGreaterThan(likesY.get(k(2))!);
  });
});

describe("tasteProfile: dislikes", () => {
  it("pulls away from what the disliked title adds, keeping the shared theme", () => {
    const disliked = [0.6, 0, 0.8]; // shares X with the path, adds Z
    const p = tasteProfile([X], [], undefined, [disliked]);
    expect(p[2]).toBeLessThan(0);
    expect(p[1]).toBeCloseTo(0);
    // exact: X − 0.5·(0.8·Z)
    expect(p[2] / p[0]).toBeCloseTo(-DISLIKE.perTitle * 0.8);
  });

  it("disliking something identical to the path changes nothing", () => {
    expect(Array.from(tasteProfile([X], [], undefined, [X]))).toEqual(Array.from(tasteProfile([X])));
  });

  it("caps the total pull across many dislikes", () => {
    const many = Array.from({ length: 10 }, () => Z);
    const p = tasteProfile([X], [], undefined, many);
    expect(p[2] / p[0]).toBeCloseTo(-DISLIKE.cap);
  });

  it("drops candidates like the disliked one, without deflating the round", () => {
    const cands = new Map<TitleKey, number[]>([
      [k(1), [0.8, 0, 0.6]], // like the disliked title
      [k(2), [0.8, 0.6, 0]],
      [k(3), [0.9, 0.3, 0.3]],
    ]);
    const keys = [...cands.keys()].map((key) => ({ key }));
    const plain = embeddingCosines(keys, { path: [X], candidates: cands });
    const after = embeddingCosines(keys, { path: [X], candidates: cands, dislikes: [[0.6, 0, 0.8]] });
    const mean = (m: Map<TitleKey, number>) => [...m.values()].reduce((s, x) => s + x, 0) / m.size;
    expect(mean(after)).toBeCloseTo(mean(plain));
    expect(after.get(k(1))!).toBeLessThan(plain.get(k(1))!);
    expect(after.get(k(2))!).toBeGreaterThan(plain.get(k(2))!);
  });
});

describe("components", () => {
  it("jaccard is case-insensitive |A∩B|/|A∪B|", () => {
    expect(jaccard(["a", "b"], ["B", "c"])).toBeCloseTo(1 / 3);
    expect(jaccard([], [])).toBe(0);
  });

  it("contentSimilarity is a weighted mean, not a sum", () => {
    const a = ft(1, ["Drama"], ["chess"]);
    expect(contentSimilarity(a, [a])).toBeCloseTo(contentSimilarity(a, [a, a, a, a]));
  });

  it("similarityFromCosine clamps to [0,1] and is monotone", () => {
    expect(similarityFromCosine(-1)).toBe(0);
    expect(similarityFromCosine(1)).toBe(1);
    expect(similarityFromCosine(0.7)).toBeLessThan(similarityFromCosine(0.8));
  });

  it("qualityPrior rewards rating and vote confidence", () => {
    expect(qualityPrior(8.5, 20000)).toBeCloseTo(1);
    expect(qualityPrior(4, 20000)).toBe(0);
    expect(qualityPrior(8.5, 60)).toBeLessThan(qualityPrior(8.5, 6000));
    expect(qualityPrior(8, 5000)).toBeGreaterThan(qualityPrior(6.5, 5000));
  });

  it("tmdbSignal is rank-aware and recency-weighted", () => {
    const l = (recs: number[], sim: number[] = []): RelatedLists => ({ recommendations: recs.map(k), similar: sim.map(k) });
    expect(rankStrength(k(1), [k(1), k(2), k(3)])).toBe(1);
    expect(rankStrength(k(3), [k(1), k(2), k(3)])).toBe(0.5);
    expect(listStrength(k(1), l([], [1]))).toBe(SIMILAR_LIST_WEIGHT);
    const window = [l([1, 2]), l([1, 3])];
    expect(tmdbSignal(k(1), window)).toBe(1);
    expect(tmdbSignal(k(3), window)).toBeGreaterThan(tmdbSignal(k(2), window));
  });
});

describe("score bounds and honesty", () => {
  it("calibrate maps any raw into integer 0..100, monotonically", () => {
    for (const r of [-5, 0, 0.3, 0.5, 1, 9]) {
      for (const mode of ["embeddings", "keywords"] as const) {
        const s = calibrate(r, mode);
        expect(Number.isInteger(s)).toBe(true);
        expect(s).toBeGreaterThanOrEqual(0);
        expect(s).toBeLessThanOrEqual(100);
      }
    }
    expect(calibrate(0.3)).toBeLessThan(calibrate(0.6));
  });

  const cand = (n: number, va = 7.5, vc = 5000): CandidateInput => ({ ...ft(n, ["Drama"], []), voteAverage: va, voteCount: vc });

  it("scoreRound: embeddings mode sorts by fit and stays in bounds", () => {
    const vecs = new Map<TitleKey, number[]>([
      [k(10), [0.95, 0.05, 0.3]],
      [k(11), [0.1, 0.95, 0.1]],
    ]);
    const { mode, scored } = scoreRound({
      path: [ft(1, [], [])],
      candidates: [cand(11), cand(10)],
      window: [],
      embeddings: { path: [X], candidates: vecs },
    });
    expect(mode).toBe("embeddings");
    expect(scored.map((s) => s.key)).toEqual([k(10), k(11)]);
    for (const s of scored) {
      expect(s.score).toBeGreaterThanOrEqual(0);
      expect(s.score).toBeLessThanOrEqual(100);
    }
  });

  it("scoreRound: same picks repeated don't inflate scores (no depth bonus)", () => {
    const vecs = new Map<TitleKey, number[]>([[k(10), [0.9, 0.2, 0.3]]]);
    const run = (pathVecs: number[][]) =>
      scoreRound({ path: [], candidates: [cand(10)], window: [], embeddings: { path: pathVecs, candidates: vecs } }).scored[0].score;
    expect(run([X, X, X, X, X])).toBe(run([X]));
  });

  it("scoreRound: falls back to keyword overlap without embeddings", () => {
    const { mode, scored } = scoreRound({
      path: [ft(1, ["Drama"], ["chess"])],
      candidates: [
        { ...ft(2, ["Comedy"], ["dog"]), voteAverage: 7, voteCount: 1000 },
        { ...ft(3, ["Drama"], ["chess"]), voteAverage: 7, voteCount: 1000 },
      ],
      window: [],
    });
    expect(mode).toBe("keywords");
    expect(scored[0].key).toBe(k(3));
  });
});

describe("selectRound: wildcards", () => {
  const s = (n: number, raw: number, similarity: number, quality: number): Scored => ({
    key: k(n),
    raw,
    score: Math.round(raw * 100),
    components: { similarity, tmdb: 0, quality },
  });
  const genreOf: Record<number, string> = { 1: "Action", 2: "Action", 3: "Action", 4: "Drama", 5: "Action", 6: "Comedy", 7: "Horror" };
  const primary = (key: TitleKey) => genreOf[Number(key.split(":")[1])];

  const scored = [
    s(1, 0.9, 0.9, 0.8),
    s(2, 0.85, 0.85, 0.8),
    s(3, 0.6, 0.6, 0.7), // ↑ top 3
    s(4, 0.55, 0.5, 0.8), // Drama: novel, good quality
    s(5, 0.5, 0.5, 0.9), // Action: already covered
    s(6, 0.45, 0.4, 0.6), // Comedy: novel
    s(7, 0.4, 0.1, 0.9), // Horror: too dissimilar
  ];

  it("returns top N plus wildcards that are good, related, and novel", () => {
    const { top, wildcards } = selectRound(scored, primary, 3, 2);
    expect(top.map((x) => x.key)).toEqual([k(1), k(2), k(3)]);
    expect(wildcards.map((x) => x.key).sort()).toEqual([k(4), k(6)]);
  });

  it("never duplicates a top pick and fills from the rest when few are eligible", () => {
    const { top, wildcards } = selectRound(scored.slice(0, 5), primary, 3, 2);
    expect(wildcards).toHaveLength(2);
    for (const w of wildcards) expect(top).not.toContain(w);
  });

  it("never pads with an unrelated title", () => {
    const unrelated = s(9, 0.3, 0.05, 0.9);
    const { wildcards } = selectRound([...scored.slice(0, 3), unrelated], primary, 3, 2);
    expect(wildcards).toEqual([]);
  });

  it("handles small pools", () => {
    expect(selectRound(scored.slice(0, 2), primary, 8, 2)).toEqual({ top: scored.slice(0, 2), wildcards: [] });
  });
});

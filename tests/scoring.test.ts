import { describe, expect, it } from "vitest";
import {
  RECENCY_DECAY,
  SIMILAR_LIST_WEIGHT,
  calibrate,
  contentSimilarity,
  jaccard,
  listStrength,
  rankStrength,
  recencyWeights,
  scoreCandidates,
  tmdbSignal,
  type FeatureTitle,
  type RelatedLists,
} from "@/lib/scoring";
import type { TitleKey } from "@/lib/types";

const ft = (key: string, genres: string[], keywords: string[]): FeatureTitle => ({
  key: key as TitleKey,
  genres,
  keywords,
});

describe("recencyWeights", () => {
  it("latest pick weighs 1, each earlier pick decays by 0.75", () => {
    expect(recencyWeights(3)).toEqual([RECENCY_DECAY ** 2, RECENCY_DECAY, 1]);
    expect(recencyWeights(1)).toEqual([1]);
    expect(recencyWeights(0)).toEqual([]);
  });
});

describe("jaccard", () => {
  it("is |A∩B| / |A∪B|, case-insensitive", () => {
    expect(jaccard(["a", "b"], ["B", "c"])).toBeCloseTo(1 / 3);
    expect(jaccard(["x"], ["x"])).toBe(1);
    expect(jaccard([], [])).toBe(0);
    expect(jaccard(["a"], [])).toBe(0);
  });
});

describe("contentSimilarity", () => {
  const scifi = ft("movie:1", ["Science Fiction"], ["space", "ai"]);
  const romance = ft("movie:2", ["Romance"], ["wedding"]);
  const candidate = ft("movie:9", ["Science Fiction"], ["space", "ai"]);

  it("recent picks matter more than old ones", () => {
    const recentScifi = contentSimilarity(candidate, [romance, scifi]);
    const oldScifi = contentSimilarity(candidate, [scifi, romance]);
    expect(recentScifi).toBeGreaterThan(oldScifi);
  });

  it("is a weighted mean, so it never grows just because the path is longer", () => {
    const one = contentSimilarity(candidate, [scifi]);
    const many = contentSimilarity(candidate, [scifi, scifi, scifi, scifi, scifi]);
    expect(many).toBeCloseTo(one);
  });
});

describe("tmdbSignal", () => {
  const k = (n: number) => `movie:${n}` as TitleKey;
  const lists = (recs: number[], sim: number[] = []): RelatedLists => ({
    recommendations: recs.map(k),
    similar: sim.map(k),
  });

  it("rankStrength: 1 at top, 0.5 at bottom, 0 when absent", () => {
    const l = [k(1), k(2), k(3)];
    expect(rankStrength(k(1), l)).toBe(1);
    expect(rankStrength(k(3), l)).toBe(0.5);
    expect(rankStrength(k(9), l)).toBe(0);
  });

  it("similar-list hits count less than recommendation hits", () => {
    expect(listStrength(k(1), lists([], [1]))).toBe(SIMILAR_LIST_WEIGHT);
    expect(listStrength(k(1), lists([1], [1]))).toBe(1);
  });

  it("is in [0, 1] and rewards agreement across the path", () => {
    const window = [lists([1, 2]), lists([1, 3])];
    expect(tmdbSignal(k(1), window)).toBe(1);
    expect(tmdbSignal(k(3), window)).toBeGreaterThan(tmdbSignal(k(2), window)); // latest pick weighs more
    expect(tmdbSignal(k(9), window)).toBe(0);
    expect(tmdbSignal(k(1), [])).toBe(0);
  });
});

describe("calibrate / score bounds", () => {
  it("maps any raw value into integer 0..100, monotonically", () => {
    const raws = [-5, 0, 0.1, 0.28, 0.5, 1, 7, Number.NaN];
    for (const r of raws.filter(Number.isFinite)) {
      const s = calibrate(r);
      expect(Number.isInteger(s)).toBe(true);
      expect(s).toBeGreaterThanOrEqual(0);
      expect(s).toBeLessThanOrEqual(100);
    }
    expect(calibrate(0.1)).toBeLessThan(calibrate(0.28));
    expect(calibrate(0.28)).toBeLessThan(calibrate(0.5));
  });

  it("scoreCandidates returns sorted, bounded scores", () => {
    const path = [ft("movie:1", ["Drama"], ["chess", "prodigy"])];
    const cands = [
      ft("movie:2", ["Comedy"], ["dog"]),
      ft("movie:3", ["Drama"], ["chess", "prodigy"]),
      ft("movie:4", ["Drama"], ["prison"]),
    ];
    const window: RelatedLists[] = [{ recommendations: ["movie:3"], similar: [] }];
    const out = scoreCandidates(path, cands, window);
    expect(out.map((s) => s.key)).toEqual(["movie:3", "movie:4", "movie:2"]);
    for (const s of out) {
      expect(s.score).toBeGreaterThanOrEqual(0);
      expect(s.score).toBeLessThanOrEqual(100);
      expect(s.raw).toBeGreaterThanOrEqual(0);
      expect(s.raw).toBeLessThanOrEqual(1);
    }
    expect(out[0].components).toEqual({ content: 1, tmdb: 1 });
  });
});

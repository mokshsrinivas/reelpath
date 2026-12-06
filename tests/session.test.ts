import { describe, expect, it } from "vitest";
import { excludedKeys, negativeSignals, pushTitle, skipCounts, startSession, confidenceTrend, truncateTo, type SessionData } from "@/lib/session";
import type { RoundResult, ScoredTitle, Title, TitleKey, TitleSummary } from "@/lib/types";

const summary = (key: string): TitleSummary => ({
  key: key as TitleKey,
  id: Number(key.split(":")[1]),
  mediaType: key.startsWith("tv") ? "tv" : "movie",
  title: key,
  year: 2000,
  posterPath: null,
  overview: "",
  voteAverage: 7,
  voteCount: 100,
  popularity: 1,
});

const round = (center: string, shown: string[], top = 50): RoundResult => ({
  pathSig: center,
  mode: "embeddings",
  center: summary(center) as Title,
  candidates: shown.map((k, i) => ({ ...summary(k), score: top - i }) as ScoredTitle),
});

/** a → b → c, where each round showed some titles. */
function sample(): SessionData {
  let s = startSession(summary("movie:1"));
  s = pushTitle(s, summary("movie:2"));
  s = pushTitle(s, summary("movie:3"));
  s.rounds = {
    0: round("movie:1", ["movie:2", "movie:8", "movie:9"], 40),
    1: round("movie:2", ["movie:3", "movie:8"], 55),
    2: round("movie:3", ["movie:8", "movie:7"], 70),
  };
  return s;
}

describe("skip counting", () => {
  it("counts shown-but-not-picked titles in completed rounds only", () => {
    const counts = skipCounts(sample());
    expect(counts.get("movie:8")).toBe(2); // skipped in rounds 0 and 1; round 2 is still open
    expect(counts.get("movie:9")).toBe(1);
    expect(counts.has("movie:2")).toBe(false); // picked
    expect(counts.has("movie:7")).toBe(false); // only in the open round
  });

  it("excludes titles skipped twice", () => {
    expect(excludedKeys(sample())).toEqual(["movie:8"]);
  });
});

describe("truncateTo (breadcrumb jump-back)", () => {
  it("keeps the path up to and including the target, and drops its round for recompute", () => {
    const s = truncateTo(sample(), 1);
    expect(s.path.map((p) => p.key)).toEqual(["movie:1", "movie:2"]);
    expect(Object.keys(s.rounds)).toEqual(["0"]);
  });

  it("un-skips titles whose skips came from dropped rounds", () => {
    const s = truncateTo(sample(), 1);
    expect(skipCounts(s).get("movie:8")).toBe(1);
    expect(excludedKeys(s)).toEqual([]);
  });

  it("ignores out-of-range indexes", () => {
    const s = sample();
    expect(truncateTo(s, 5)).toBe(s);
    expect(truncateTo(s, -1)).toBe(s);
  });

  it("jumping to the seed leaves just the seed", () => {
    const s = truncateTo(sample(), 0);
    expect(s.path).toHaveLength(1);
    expect(s.rounds).toEqual({});
  });
});

describe("negativeSignals", () => {
  it("lists skipped titles from completed rounds, tagged by round", () => {
    expect(negativeSignals(sample())).toEqual([
      { key: "movie:8", round: 0 },
      { key: "movie:9", round: 0 },
      { key: "movie:8", round: 1 },
    ]);
  });
  it("only looks back maxRounds rounds", () => {
    expect(negativeSignals(sample(), 1)).toEqual([{ key: "movie:8", round: 1 }]);
  });
  it("forgets skips from rounds dropped by a jump-back", () => {
    expect(negativeSignals(truncateTo(sample(), 1))).toEqual([
      { key: "movie:8", round: 0 },
      { key: "movie:9", round: 0 },
    ]);
  });
});

describe("pushTitle / confidenceTrend", () => {
  it("does not add a title already in the path", () => {
    const s = sample();
    expect(pushTitle(s, summary("movie:2"))).toBe(s);
  });
  it("reports mean top-match score per round, in order, ignoring wildcards", () => {
    const s = sample();
    s.rounds[2].candidates.push({ ...s.rounds[2].candidates[0], key: "movie:99" as TitleKey, score: 1, wildcard: true });
    expect(confidenceTrend(s).map((t) => t.value)).toEqual([39, 55, 70]); // (40+39+38)/3, (55+54)/2, (70+69)/2
    expect(confidenceTrend(s).map((t) => t.label)).toEqual(["movie:1", "movie:2", "movie:3"]);
  });
});

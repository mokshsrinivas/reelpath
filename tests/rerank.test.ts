import { describe, expect, it } from "vitest";
import {
  applyAdjustments,
  buildRerankPrompt,
  clampAdjustment,
  parseRerankResponse,
  trimReason,
} from "@/lib/rerank";
import type { Title, TitleKey } from "@/lib/types";

const title = (key: string, name: string, extra: Partial<Title> = {}): Title => ({
  key: key as TitleKey,
  id: Number(key.split(":")[1]),
  mediaType: key.startsWith("tv") ? "tv" : "movie",
  title: name,
  year: 2000,
  posterPath: null,
  overview: "First sentence here. Second sentence.",
  voteAverage: 7,
  voteCount: 1000,
  popularity: 1,
  genres: ["Drama"],
  keywords: [],
  keywordIds: [],
  runtime: 100,
  seasonCount: null,
  episodeCount: null,
  originalLanguage: "en",
  creators: [],
  cast: [],
  tagline: null,
  backdropPath: null,
  providers: null,
  trailer: null,
  ...extra,
});

describe("buildRerankPrompt", () => {
  it("includes the path in order, stated likes, and candidate ids", () => {
    const p = buildRerankPrompt({
      path: [title("movie:1", "Seed"), title("tv:2", "Next", { tagline: "A tagline." })],
      intent: "dark humor, twisty plot",
      candidates: [{ title: title("movie:3", "Cand"), score: 71 }],
    });
    expect(p.indexOf("1. Seed (2000, film): First sentence here.")).toBeGreaterThan(-1);
    expect(p).toContain("2. Next (2000, TV): A tagline.");
    expect(p).toContain("STATED LIKES: dark humor, twisty plot");
    expect(p).toContain("id=movie:3 | Cand (2000, film) | Drama | score 71");
  });

  it("lists Not-for-me titles only when there are some", () => {
    const base = { path: [title("movie:1", "Seed")], intent: "", candidates: [{ title: title("movie:3", "Cand"), score: 50 }] };
    expect(buildRerankPrompt(base)).not.toContain("NOT FOR ME");
    const p = buildRerankPrompt({ ...base, disliked: [title("movie:9", "Nope")] });
    expect(p).toContain("NOT FOR ME:\n- Nope (2000, film): First sentence here.");
  });

  it("says so when no likes were given", () => {
    const p = buildRerankPrompt({ path: [title("movie:1", "S")], intent: "  ", candidates: [] });
    expect(p).toContain("STATED LIKES: (none given)");
  });
});

describe("parseRerankResponse", () => {
  const keys: TitleKey[] = ["movie:3", "movie:4"];

  it("clamps adjustments, trims reasons, drops unknown or duplicate ids", () => {
    const r = parseRerankResponse(
      {
        summary: "You want brains with your action.",
        candidates: [
          { id: "movie:3", adjustment: 25, reason: "one two three four five six seven eight nine ten eleven twelve thirteen" },
          { id: "movie:3", adjustment: -5, reason: "duplicate" },
          { id: "movie:4", adjustment: -3.6, reason: '"tense, quiet"' },
          { id: "movie:999", adjustment: 5, reason: "not a candidate" },
        ],
      },
      keys,
    );
    expect(r.summary).toBe("You want brains with your action.");
    expect(r.items.get("movie:3")).toEqual({
      adjustment: 10,
      reason: "one two three four five six seven eight nine ten eleven twelve",
    });
    expect(r.items.get("movie:4")).toEqual({ adjustment: -4, reason: "tense, quiet" });
    expect(r.items.size).toBe(2);
  });

  it("throws on a malformed response so the caller can fall back", () => {
    expect(() => parseRerankResponse({ candidates: [] }, keys)).toThrow();
    expect(() => parseRerankResponse("not json", keys)).toThrow();
    expect(() => parseRerankResponse({ summary: "x", candidates: [{ id: "movie:3" }] }, keys)).toThrow();
  });
});

describe("helpers", () => {
  it("clampAdjustment rounds into [-10, 10]", () => {
    expect(clampAdjustment(11)).toBe(10);
    expect(clampAdjustment(-40)).toBe(-10);
    expect(clampAdjustment(2.4)).toBe(2);
  });
  it("trimReason keeps at most 12 words and strips quotes", () => {
    expect(trimReason('"a  b c"')).toBe("a b c");
    expect(trimReason(Array(15).fill("w").join(" ")).split(" ")).toHaveLength(12);
  });
});

describe("applyAdjustments", () => {
  const scored = [
    { key: "movie:1" as TitleKey, score: 80, raw: 0.8 },
    { key: "movie:2" as TitleKey, score: 75, raw: 0.75 },
    { key: "movie:3" as TitleKey, score: 98, raw: 0.98 },
  ];

  it("adds adjustments, clamps to 0..100, re-sorts, and attaches reasons", () => {
    const out = applyAdjustments(
      scored,
      new Map([
        ["movie:2" as TitleKey, { adjustment: 9, reason: "better fit" }],
        ["movie:3" as TitleKey, { adjustment: 5, reason: "sequel" }],
      ]),
    );
    expect(out.map((s) => [s.key, s.score])).toEqual([
      ["movie:3", 100],
      ["movie:2", 84],
      ["movie:1", 80],
    ]);
    expect(out[1]).toMatchObject({ llm: 9, reason: "better fit" });
    expect(out[2]).toMatchObject({ llm: 0 });
    expect(out[2]).not.toHaveProperty("reason");
  });

  it("with no adjustments is the identity on scores (the fallback path)", () => {
    const out = applyAdjustments(scored, new Map());
    expect(out.map((s) => s.score)).toEqual([98, 80, 75]);
  });
});

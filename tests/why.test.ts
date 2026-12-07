import { describe, expect, it } from "vitest";
import { buildWhyPrompt, clipWords, parseWhyResponse } from "@/lib/why";
import type { Title } from "@/lib/types";

const t = (title: string, overview = "A story."): Title => ({
  key: "movie:1",
  id: 1,
  mediaType: "movie",
  title,
  year: 1999,
  posterPath: null,
  overview,
  voteAverage: 7,
  voteCount: 100,
  popularity: 1,
  genres: ["Science Fiction"],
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
});

describe("why it fits", () => {
  it("prompt lists the path, stated likes and the choice", () => {
    const p = buildWhyPrompt({ path: [t("The Matrix")], intent: "philosophy", chosen: t("The Fly", "A scientist…") });
    expect(p).toContain("1. The Matrix (1999, film)");
    expect(p).toContain("STATED LIKES: philosophy");
    expect(p).toContain("CHOSEN: The Fly (1999, film) | Science Fiction | A scientist…");
  });

  it("matches threads to path titles even when the model echoes the label", () => {
    const r = parseWhyResponse(
      {
        headline: "Tech that gets under your skin.",
        why: "You like it.",
        threads: [
          { from: "The Matrix (1999, film)", link: "machines reshaping the body." },
          { from: "the matrix", link: "duplicate" },
          { from: "Inception", link: "not in the path" },
          { from: "eXistenZ", link: "flesh-and-wire game pods" },
        ],
      },
      ["The Matrix", "eXistenZ"],
    );
    expect(r.headline).toBe("Tech that gets under your skin");
    expect(r.threads).toEqual([
      { from: "The Matrix", link: "machines reshaping the body" },
      { from: "eXistenZ", link: "flesh-and-wire game pods" },
    ]);
  });

  it("throws on a bad shape (caller falls back)", () => {
    expect(() => parseWhyResponse({ why: "x" }, [])).toThrow();
  });

  it("clipWords never cuts mid-word", () => {
    expect(clipWords("short", 10)).toBe("short");
    expect(clipWords("a brilliant scientific breakthrough turns personal", 30)).toBe("a brilliant scientific…");
  });
});

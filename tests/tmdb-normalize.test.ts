import { describe, expect, it } from "vitest";
import { normalizeDetails, normalizeSearchResults, pickTrailer, rankSearchResults, type RawVideo } from "@/lib/tmdb-normalize";
import { parseTitleKey } from "@/lib/types";

describe("parseTitleKey", () => {
  it("parses movie and tv keys", () => {
    expect(parseTitleKey("movie:603")).toEqual({ mediaType: "movie", id: 603 });
    expect(parseTitleKey("tv:1396")).toEqual({ mediaType: "tv", id: 1396 });
  });
  it("rejects anything else", () => {
    for (const bad of ["person:1", "movie:", "movie:abc", "603", "movie:1:2"]) {
      expect(parseTitleKey(bad)).toBeNull();
    }
  });
});

describe("normalizeSearchResults", () => {
  it("keeps only movies and tv, with composite keys", () => {
    const out = normalizeSearchResults([
      { id: 1, media_type: "movie", title: "A", release_date: "1999-03-31" },
      { id: 1, media_type: "tv", name: "B", first_air_date: "2008-01-20" },
      { id: 2, media_type: "person", name: "Someone" },
    ]);
    expect(out.map((t) => t.key)).toEqual(["movie:1", "tv:1"]);
    expect(out[0]).toMatchObject({ title: "A", year: 1999 });
    expect(out[1]).toMatchObject({ title: "B", year: 2008 });
  });
  it("handles missing dates", () => {
    const [t] = normalizeSearchResults([{ id: 5, media_type: "movie", title: "X", release_date: "" }]);
    expect(t.year).toBeNull();
  });
});

describe("rankSearchResults", () => {
  it("puts a widely-seen exact match above an obscure earlier result", () => {
    const [obscure, famous, oldNamesake] = normalizeSearchResults([
      { id: 1, media_type: "movie", title: "Bikini Inception", vote_count: 40, popularity: 3 },
      { id: 2, media_type: "movie", title: "Inception", vote_count: 38000, popularity: 60 },
      { id: 3, media_type: "movie", title: "Inception", vote_count: 2, popularity: 0.5 },
    ]);
    const out = rankSearchResults([obscure, oldNamesake, famous], "inception");
    expect(out[0].key).toBe("movie:2");
  });
});

describe("normalizeDetails", () => {
  it("movie: director, top-5 cast by billing order, keywords, US providers", () => {
    const t = normalizeDetails(
      {
        id: 603,
        title: "The Matrix",
        release_date: "1999-03-31",
        runtime: 136,
        genres: [{ id: 1, name: "Action" }],
        keywords: { keywords: [{ name: "simulation" }] },
        credits: {
          cast: [6, 5, 4, 3, 2, 1].map((n) => ({ name: `c${n}`, order: n })),
          crew: [
            { name: "Lana", job: "Director" },
            { name: "Lilly", job: "Director" },
            { name: "Bill", job: "Producer" },
          ],
        },
        "watch/providers": {
          results: {
            US: {
              link: "https://x",
              flatrate: [
                { provider_id: 2, provider_name: "B", logo_path: "/b", display_priority: 5 },
                { provider_id: 1, provider_name: "A", logo_path: "/a", display_priority: 1 },
              ],
            },
          },
        },
      },
      "movie",
      "US",
    );
    expect(t.key).toBe("movie:603");
    expect(t.creators).toEqual(["Lana", "Lilly"]);
    expect(t.cast).toEqual(["c1", "c2", "c3", "c4", "c5"]);
    expect(t.keywords).toEqual(["simulation"]);
    expect(t.runtime).toBe(136);
    expect(t.providers?.flatrate.map((p) => p.name)).toEqual(["A", "B"]);
  });

  it("tv: creators, keywords under results, runtime fallback, missing region → null", () => {
    const t = normalizeDetails(
      {
        id: 1396,
        name: "Breaking Bad",
        first_air_date: "2008-01-20",
        episode_run_time: [],
        last_episode_to_air: { runtime: 47 },
        number_of_seasons: 5,
        number_of_episodes: 62,
        created_by: [{ name: "Vince Gilligan" }],
        keywords: { results: [{ name: "drug dealer" }] },
        "watch/providers": { results: { GB: {} } },
      },
      "tv",
      "US",
    );
    expect(t.key).toBe("tv:1396");
    expect(t.creators).toEqual(["Vince Gilligan"]);
    expect(t.keywords).toEqual(["drug dealer"]);
    expect(t.runtime).toBe(47);
    expect(t.seasonCount).toBe(5);
    expect(t.providers).toBeNull();
  });
});

describe("pickTrailer", () => {
  const v = (name: string, extra: Partial<RawVideo> = {}): RawVideo => ({
    key: name.replace(/\W/g, ""),
    name,
    site: "YouTube",
    type: "Trailer",
    official: true,
    iso_639_1: "en",
    published_at: "2020-01-01",
    ...extra,
  });

  it("prefers the original official trailer over clips, teasers and re-release spots", () => {
    const t = pickTrailer([
      v("Rescuing Morpheus Clip", { type: "Clip" }),
      v("How it was made", { type: "Featurette" }),
      v("Anniversary Spot", { type: "Teaser" }),
      v("Official 25th Anniversary Trailer", { published_at: "2024-09-17" }),
      v("Official Trailer", { published_at: "2014-05-01" }),
      v("Official Trailer 2", { published_at: "2015-05-01" }),
    ]);
    expect(t).toEqual({ youtubeKey: "OfficialTrailer", name: "Official Trailer" });
  });

  it("prefers a full trailer over an earlier one named 'Teaser Trailer'", () => {
    const t = pickTrailer([v("Teaser Trailer", { published_at: "2013-12-14" }), v("Trailer", { published_at: "2014-05-16" })]);
    expect(t?.name).toBe("Trailer");
  });

  it("falls back to a teaser, ignores non-YouTube, and returns null when nothing fits", () => {
    expect(pickTrailer([v("Teaser", { type: "Teaser" }), v("Vimeo", { site: "Vimeo" })])?.name).toBe("Teaser");
    expect(pickTrailer([v("Clip", { type: "Clip" })])).toBeNull();
    expect(pickTrailer(undefined)).toBeNull();
  });
});

describe("fingerprint", () => {
  it("follows the documented format", async () => {
    const { fingerprint } = await import("@/lib/fingerprint");
    const t = normalizeDetails(
      {
        id: 1,
        title: "Heat",
        release_date: "1995-12-15",
        overview: "A crew of thieves.",
        genres: [{ id: 1, name: "Crime" }],
        keywords: { keywords: [{ name: "heist" }] },
        credits: { cast: [{ name: "Al Pacino", order: 0 }], crew: [{ name: "Michael Mann", job: "Director" }] },
      },
      "movie",
      "US",
    );
    expect(fingerprint(t)).toBe(
      "Heat (1995, Movie). Genres: Crime. Keywords: heist. Director: Michael Mann. Cast: Al Pacino. Overview: A crew of thieves.",
    );
  });
});

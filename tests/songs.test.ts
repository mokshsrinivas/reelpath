import { describe, expect, it } from "vitest";
import { buildRerankPrompt, label, oneLine, pathLines } from "@/lib/rerank";
import { scoreRound } from "@/lib/scoring";
import {
  FEATURE_RANGE,
  capPerArtist,
  interleave,
  playlistCenter,
  featureScore,
  featureSimilarity,
  formatDuration,
  normalizeTrack,
  normalizeTrackSummary,
  parseAnalysisResponse,
  popularityPrior,
  songFingerprint,
  songIdentity,
  stems,
  tempoWord,
  type RawDeezerTrack,
} from "@/lib/songs";
import { kindOf, parseScreenKey, parseTitleKey, type SongAnalysis, type TitleKey } from "@/lib/types";
import { parseWhyResponse } from "@/lib/why";

const raw: RawDeezerTrack = {
  id: 75812668,
  title: "Holocene (Remastered)",
  title_short: "Holocene",
  duration: 337,
  rank: 687410,
  explicit_lyrics: false,
  preview: "https://cdnt-preview.dzcdn.net/x.mp3?hdnea=exp=1",
  link: "https://www.deezer.com/track/75812668",
  release_date: "2011-06-17",
  contributors: [
    { id: 78668, name: "Bon Iver" },
    { id: 9, name: "Guest" },
  ],
  artist: { id: 78668, name: "Bon Iver" },
  album: { id: 1, title: "Bon Iver, Bon Iver", cover_big: "https://cdn/500.jpg", cover_xl: "https://cdn/1000.jpg" },
};

const folk: SongAnalysis = {
  tempoBpm: 76,
  key: "A minor",
  energy: 0.3,
  valence: 0.3,
  danceability: 0.25,
  acousticness: 0.85,
  instruments: ["fingerpicked acoustic guitar", "soft piano"],
  vocals: "breathy falsetto",
  production: "warm tape reverb",
  genres: ["indie folk", "chamber folk"],
  moods: ["melancholic", "wistful", "dreamy"],
  evokes: "A cold dawn drive through fog.",
};
const folk2: SongAnalysis = {
  ...folk,
  tempoBpm: 82,
  energy: 0.35,
  instruments: ["acoustic guitar", "strings"],
  genres: ["folk", "indie folk"],
  moods: ["melancholy", "dreamy", "tender"],
};
const house: SongAnalysis = {
  tempoBpm: 124,
  key: "F major",
  energy: 0.9,
  valence: 0.85,
  danceability: 0.92,
  acousticness: 0.05,
  instruments: ["four-on-the-floor kick", "vocoder", "filtered disco sample"],
  vocals: "vocoded robotic vocals",
  production: "compressed, punchy club mix",
  genres: ["french house", "disco"],
  moods: ["euphoric", "celebratory", "energetic"],
  evokes: "A packed dance floor at 2am.",
};

describe("keys", () => {
  it("parses song keys and keeps TMDB lookups screen-only", () => {
    expect(parseTitleKey("song:75812668")).toEqual({ mediaType: "song", id: 75812668 });
    expect(parseScreenKey("song:1")).toBeNull();
    expect(parseScreenKey("tv:1396")).toEqual({ mediaType: "tv", id: 1396 });
    expect(kindOf("song:1" as TitleKey)).toBe("song");
    expect(kindOf({ mediaType: "movie" })).toBe("screen");
    expect(parseTitleKey("album:1")).toBeNull();
  });
});

describe("Deezer normalization", () => {
  it("builds a summary with artist, cover and year", () => {
    const s = normalizeTrackSummary(raw);
    expect(s).toMatchObject({ key: "song:75812668", mediaType: "song", title: "Holocene", subtitle: "Bon Iver", year: 2011 });
    expect(s.posterPath).toBe("https://cdn/500.jpg");
  });

  it("puts the listening notes into the shared Title shape", () => {
    const t = normalizeTrack(raw, ["Alternative"], folk);
    expect(t.genres).toEqual(["indie folk", "chamber folk", "Alternative"]);
    expect(t.keywords).toContain("melancholic");
    expect(t.keywords).toContain("soft piano");
    expect(t.overview).toBe(folk.evokes);
    expect(t.cast).toEqual(["Guest"]);
    expect(t.song).toMatchObject({ artist: "Bon Iver", durationSec: 337, hasPreview: true, analysis: folk });
    expect(normalizeTrack({ ...raw, preview: "" }, [], null).song?.hasPreview).toBe(false);
  });

  it("treats remasters and live versions of a recording as the same song", () => {
    const a = songIdentity({ title: "Holocene", subtitle: "Bon Iver" });
    expect(songIdentity({ title: "Holocene (Remastered 2021)", subtitle: "Bon Iver" })).toBe(a);
    expect(songIdentity({ title: "Holocene - Live at AIR Studios", subtitle: "Bon Iver" })).toBe(a);
    expect(songIdentity({ title: "Holocene", subtitle: "Vitamin String Quartet" })).not.toBe(a);
  });

  it("maps Deezer rank to a popularity prior on a log scale", () => {
    expect(popularityPrior(0)).toBe(0);
    expect(popularityPrior(100_000)).toBe(0);
    expect(popularityPrior(700_000)).toBeCloseTo(0.7, 1);
    expect(popularityPrior(5_000_000)).toBe(1);
    expect(popularityPrior(300_000)).toBeLessThan(popularityPrior(700_000));
  });

  it("formats durations", () => {
    expect(formatDuration(337)).toBe("5:37");
    expect(formatDuration(0)).toBe("");
  });
});

describe("parseAnalysisResponse", () => {
  const item = (index: number, over: object = {}) => ({
    index,
    tempo_bpm: 76.4,
    key: "A minor",
    energy: 1.4,
    valence: -0.2,
    danceability: 0.3,
    acousticness: 0.8,
    instruments: ["guitar", "Guitar", "piano"],
    vocals: "falsetto",
    production: "warm",
    genres: ["indie folk"],
    moods: ["sad", "dreamy"],
    evokes: "fog",
    ...over,
  });

  it("validates, clamps and dedupes", () => {
    const out = parseAnalysisResponse({ songs: [item(0)] }, 1);
    const a = out.get(0)!;
    expect(a.tempoBpm).toBe(76);
    expect(a.energy).toBe(1);
    expect(a.valence).toBe(0);
    expect(a.instruments).toEqual(["guitar", "piano"]);
  });

  it("drops out-of-range indexes, duplicates, empty notes and junk", () => {
    const out = parseAnalysisResponse(
      { songs: [item(0), item(0, { key: "B" }), item(5), item(1, { moods: [] }), { index: 2 }] },
      3,
    );
    expect([...out.keys()]).toEqual([0]);
    expect(out.get(0)!.key).toBe("A minor");
    expect(parseAnalysisResponse("nope", 1).size).toBe(0);
  });
});

describe("song similarity from listening notes", () => {
  it("stems words so near-synonyms overlap", () => {
    expect([...stems(["melancholic"])]).toEqual([...stems(["melancholy"])]);
    expect(stems(["synth and the bass"]).has("and")).toBe(false);
  });

  it("rates two folk songs far closer than folk vs house", () => {
    const close = featureSimilarity(folk, folk2);
    const far = featureSimilarity(folk, house);
    expect(close).toBeGreaterThan(0.6);
    expect(far).toBeLessThan(FEATURE_RANGE.floor);
    expect(featureScore(far)).toBe(0);
    expect(featureScore(close)).toBeGreaterThan(0.6);
    expect(featureSimilarity(folk, house)).toBeCloseTo(featureSimilarity(house, folk), 10);
  });

  it("fingerprints the sound only (no title or artist)", () => {
    const fp = songFingerprint(folk);
    expect(fp).toContain("slow (~76 BPM), A minor");
    expect(fp).toContain("low energy, dark or sad");
    expect(fp).toContain("mostly acoustic");
    expect(fp).not.toMatch(/Holocene|Bon Iver/);
    expect(tempoWord(128)).toBe("upbeat");
  });
});

describe("prompts for songs", () => {
  const song = normalizeTrack(raw, [], folk);
  it("labels songs with artist and describes the sound", () => {
    expect(label(song)).toBe("Holocene by Bon Iver (2011, song)");
    expect(oneLine(song, 300)).toContain("melancholic, wistful, dreamy");
    expect(oneLine(normalizeTrack(raw, ["Pop"], null), 200)).toBe("Pop (not listened to)");
    const prompt = buildRerankPrompt({ path: [song], intent: "", candidates: [{ title: song, score: 50 }] });
    expect(prompt).toContain("id=song:75812668");
  });

  it("matches why-threads that echo the song label", () => {
    const why = { headline: "x", why: "y", threads: [{ from: "Holocene by Bon Iver", link: "same falsetto" }] };
    expect(parseWhyResponse(why, ["Holocene"]).threads).toEqual([{ from: "Holocene", link: "same falsetto" }]);
  });
});

describe("scoreRound overrides (used by songs)", () => {
  const key = (n: number) => `song:${n}` as TitleKey;
  const cand = (n: number) => ({ key: key(n), genres: [], keywords: [], voteAverage: 0, voteCount: 0 });
  const window = [{ recommendations: [key(1), key(2)], similar: [] }];

  it("uses the quality map and fallback similarity without embeddings", () => {
    const { mode, scored } = scoreRound({
      path: [{ key: key(0), genres: [], keywords: [] }],
      candidates: [cand(1), cand(2)],
      window,
      quality: new Map([
        [key(1), 0.2],
        [key(2), 0.9],
      ]),
      fallbackSimilarity: (c) => (c.key === key(1) ? 0.9 : 0.1),
    });
    expect(mode).toBe("keywords");
    const one = scored.find((s) => s.key === key(1))!;
    expect(one.components).toMatchObject({ similarity: 0.9, quality: 0.2 });
    expect(scored[0].key).toBe(key(1));
  });

  it("blends a second similarity into embedding mode", () => {
    const v = new Float32Array([1, 0]);
    const { scored } = scoreRound({
      path: [{ key: key(0), genres: [], keywords: [] }],
      candidates: [cand(1)],
      window,
      embeddings: { path: [v], candidates: new Map([[key(1), v]]) },
      cosineRange: { floor: 0.5, ceil: 1 },
      similarityBlend: { weight: 0.5, fn: () => 0 },
    });
    expect(scored[0].components.similarity).toBeCloseTo(0.5, 5);
  });
});

describe("playlists", () => {
  const a = normalizeTrack(raw, [], folk);
  const b = normalizeTrack({ ...raw, id: 2, title_short: "Da Funk", artist: { id: 27, name: "Daft Punk" } }, [], house);

  it("interleaves lists so each song contributes equally", () => {
    expect(interleave([[1, 2, 3], [4], [5, 6]])).toEqual([1, 4, 5, 2, 6, 3]);
    expect(interleave([])).toEqual([]);
  });

  it("caps songs per artist in order", () => {
    const items = [{ a: 1 }, { a: 1 }, { a: 2 }, { a: 1 }, { a: undefined }];
    expect(capPerArtist(items, (x) => x.a, 2)).toEqual([{ a: 1 }, { a: 1 }, { a: 2 }, { a: undefined }]);
    expect(capPerArtist(items, (x) => x.a, Infinity)).toHaveLength(5);
  });

  it("builds a stand-in center for the playlist", () => {
    const c = playlistCenter([a, b]);
    expect(c.title).toBe("Your playlist");
    expect(c.subtitle).toBe("2 songs · Bon Iver, Daft Punk");
    expect(c.key).toBe(b.key);
    expect(c.song).toBeUndefined();
    expect(c.keywords).toContain("melancholic");
    expect(c.keywords).toContain("euphoric");
  });

  it("lists a playlist as one equal-weight group in prompts", () => {
    const lines = pathLines([a, b, a], 2).join("\n");
    expect(lines).toContain("STARTING PLAYLIST");
    expect(lines).toContain("- Holocene by Bon Iver");
    expect(lines).toContain("PICKS AFTER THE PLAYLIST (oldest first):\n1. Holocene");
    expect(pathLines([a], 1)[0]).toBe("PATH (oldest first):");
  });
});

/**
 * Songs: pure helpers for Deezer data, Gemini's listening notes and the text we embed.
 * No I/O, so everything here is unit-testable. Server calls live in lib/server/songs.ts.
 */
import { z } from "zod";
import type { SongAnalysis, SongInfo, Title, TitleKey, TitleSummary } from "./types";

/* ---------- Deezer ---------- */

export interface RawDeezerTrack {
  id: number;
  title: string;
  title_short?: string;
  title_version?: string;
  duration?: number;
  rank?: number;
  explicit_lyrics?: boolean;
  preview?: string;
  link?: string;
  release_date?: string;
  bpm?: number;
  contributors?: { id: number; name: string; role?: string }[];
  artist: { id: number; name: string };
  album?: { id: number; title?: string; cover_medium?: string; cover_big?: string; cover_xl?: string; release_date?: string };
  readable?: boolean;
}

export const songKey = (id: number): TitleKey => `song:${id}`;

function yearOf(...dates: (string | undefined)[]): number | null {
  for (const d of dates) {
    const y = d ? Number(d.slice(0, 4)) : NaN;
    if (Number.isFinite(y) && y > 1800) return y;
  }
  return null;
}

export function normalizeTrackSummary(t: RawDeezerTrack): TitleSummary {
  return {
    key: songKey(t.id),
    id: t.id,
    mediaType: "song",
    title: (t.title_short || t.title).trim(),
    subtitle: t.artist.name,
    year: yearOf(t.release_date, t.album?.release_date),
    posterPath: t.album?.cover_big ?? t.album?.cover_medium ?? null,
    overview: "",
    voteAverage: 0,
    voteCount: 0,
    popularity: t.rank ?? 0,
  };
}

export function normalizeTrack(t: RawDeezerTrack, albumGenres: string[], analysis: SongAnalysis | null): Title {
  const base = normalizeTrackSummary(t);
  const song: SongInfo = {
    artist: t.artist.name,
    artistId: t.artist.id,
    album: t.album?.title ?? "",
    durationSec: t.duration ?? 0,
    rank: t.rank ?? 0,
    link: t.link ?? `https://www.deezer.com/track/${t.id}`,
    explicit: !!t.explicit_lyrics,
    hasPreview: !!t.preview,
    analysis,
  };
  const featured = (t.contributors ?? []).map((c) => c.name).filter((n) => n !== t.artist.name);
  return {
    ...base,
    genres: dedupeCi([...(analysis?.genres ?? []), ...albumGenres]).slice(0, 4),
    keywords: analysis ? dedupeCi([...analysis.moods, ...analysis.instruments]) : [],
    keywordIds: [],
    runtime: null,
    seasonCount: null,
    episodeCount: null,
    originalLanguage: "",
    creators: [t.artist.name],
    cast: featured.slice(0, 5),
    tagline: null,
    overview: analysis?.evokes ?? "",
    backdropPath: t.album?.cover_xl ?? null,
    providers: null,
    trailer: null,
    song,
  };
}

function dedupeCi(list: string[]): string[] {
  const seen = new Set<string>();
  return list.filter((x) => {
    const k = x.trim().toLowerCase();
    if (!k || seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

/**
 * Same recording under a different release ("Holocene - Remastered", live, radio edit…)
 * collapses to one key, so a round never shows a song twice.
 */
export function songIdentity(t: { title: string; subtitle?: string }): string {
  const title = t.title
    .toLowerCase()
    .replace(/\s*[([].*?[)\]]\s*/g, " ")
    .replace(/\s+-\s+.*$/, "")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
  return `${title}|${(t.subtitle ?? "").toLowerCase().trim()}`;
}

/**
 * Deezer rank → 0..1 on a log scale: 100k → 0, ~300k → 0.4, ~700k → 0.7, 1.6M+ → 1.
 * Plays the role of "quality" for songs. (Most of a radio list sits at 300k–800k, so a
 * wider scale would rate nearly everything ~0.9.)
 */
export function popularityPrior(rank: number): number {
  if (!(rank > 0)) return 0;
  return Math.min(1, Math.max(0, (Math.log10(rank) - 5) / 1.2));
}

/** Keep at most `max` items per artist, in order. */
export function capPerArtist<T>(items: T[], artistOf: (item: T) => number | undefined, max: number): T[] {
  const n = new Map<number, number>();
  return items.filter((it) => {
    const a = artistOf(it);
    if (a == null) return true;
    const c = n.get(a) ?? 0;
    n.set(a, c + 1);
    return c < max;
  });
}

/** Round-robin merge: everyone's 1st, then everyone's 2nd… so each list contributes equally. */
export function interleave<T>(lists: T[][]): T[] {
  const out: T[] = [];
  const longest = Math.max(0, ...lists.map((l) => l.length));
  for (let i = 0; i < longest; i++) for (const l of lists) if (i < l.length) out.push(l[i]);
  return out;
}

/**
 * The center of a playlist's first round: a stand-in "song" for the whole playlist.
 * Its key is the playlist's last song (that song is in the path, so it can't also be a candidate).
 */
export function playlistCenter(songs: Title[]): Title {
  const last = songs[songs.length - 1];
  const artists = [...new Set(songs.map((s) => s.subtitle).filter(Boolean))];
  const moods = dedupeCi(songs.flatMap((s) => s.song?.analysis?.moods ?? []));
  return {
    ...last,
    title: "Your playlist",
    subtitle: `${songs.length} songs · ${artists.slice(0, 3).join(", ")}${artists.length > 3 ? "…" : ""}`,
    year: null,
    overview: "",
    genres: dedupeCi(songs.flatMap((s) => s.genres)).slice(0, 4),
    keywords: moods,
    creators: artists as string[],
    cast: [],
    song: undefined,
  };
}

/* ---------- Gemini listening ---------- */

export const ANALYSIS_SYSTEM_INSTRUCTION = `You are a music analyst with great ears.
You get several 30-second audio clips, in order. Describe the MUSIC in each clip: what you actually hear, not what you know about the song or artist.
For each clip return:
- "index": the clip's position (0-based).
- "tempo_bpm": integer estimate. "key": e.g. "A minor" (best guess).
- "energy", "valence" (sad 0 → happy 1), "danceability", "acousticness": numbers from 0 to 1.
- "instruments": up to 6 specific sounds (e.g. "fingerpicked acoustic guitar", "808 bass", "string section").
- "vocals": one short phrase (e.g. "breathy falsetto, layered harmonies", or "instrumental").
- "production": one short phrase about the sound/mix (e.g. "lo-fi tape warmth, roomy reverb").
- "genres": up to 3 specific genres you hear.
- "moods": 3 to 6 adjectives for the feeling.
- "evokes": one or two sentences, second person is fine, about the feeling, scene or memory the music evokes. Concrete and sensory; no song or artist names.`;

export function buildAnalysisPrompt(songs: { title: string; artist: string }[]): string {
  return `Clips, in order: ${songs.map((s, i) => `${i}: "${s.title}" by ${s.artist}`).join("; ")}. Titles are only for labeling: judge the sound.`;
}

const num01 = { type: "number" };
export const ANALYSIS_JSON_SCHEMA = {
  type: "object",
  properties: {
    songs: {
      type: "array",
      items: {
        type: "object",
        properties: {
          index: { type: "integer" },
          tempo_bpm: { type: "integer" },
          key: { type: "string" },
          energy: num01,
          valence: num01,
          danceability: num01,
          acousticness: num01,
          instruments: { type: "array", items: { type: "string" } },
          vocals: { type: "string" },
          production: { type: "string" },
          genres: { type: "array", items: { type: "string" } },
          moods: { type: "array", items: { type: "string" } },
          evokes: { type: "string" },
        },
        required: [
          "index",
          "tempo_bpm",
          "key",
          "energy",
          "valence",
          "danceability",
          "acousticness",
          "instruments",
          "vocals",
          "production",
          "genres",
          "moods",
          "evokes",
        ],
      },
    },
  },
  required: ["songs"],
} as const;

const unit = z.number().transform((x) => Math.min(1, Math.max(0, x)));
const words = (max: number, each = 40) =>
  z
    .array(z.string())
    .transform((xs) => dedupeCi(xs.map((x) => x.trim().slice(0, each))).slice(0, max));
const RawAnalysis = z.object({
  index: z.number().int(),
  tempo_bpm: z.number().transform((x) => Math.round(Math.min(250, Math.max(30, x)))),
  key: z.string().transform((s) => s.trim().slice(0, 20)),
  energy: unit,
  valence: unit,
  danceability: unit,
  acousticness: unit,
  instruments: words(6),
  vocals: z.string().transform((s) => s.trim().slice(0, 120)),
  production: z.string().transform((s) => s.trim().slice(0, 140)),
  genres: words(3, 30),
  moods: words(6, 24),
  evokes: z.string().transform((s) => s.trim().slice(0, 320)),
});

/** Validate Gemini's answer; returns one analysis per clip index (missing or invalid → absent). */
export function parseAnalysisResponse(raw: unknown, count: number): Map<number, SongAnalysis> {
  const out = new Map<number, SongAnalysis>();
  const list = (raw as { songs?: unknown })?.songs;
  if (!Array.isArray(list)) return out;
  for (const item of list) {
    const r = RawAnalysis.safeParse(item);
    if (!r.success || r.data.index < 0 || r.data.index >= count || out.has(r.data.index)) continue;
    if (!r.data.evokes || r.data.moods.length === 0) continue;
    const a = r.data;
    out.set(a.index, {
      tempoBpm: a.tempo_bpm,
      key: a.key,
      energy: a.energy,
      valence: a.valence,
      danceability: a.danceability,
      acousticness: a.acousticness,
      instruments: a.instruments,
      vocals: a.vocals,
      production: a.production,
      genres: a.genres,
      moods: a.moods,
      evokes: a.evokes,
    });
  }
  return out;
}

/* ---------- Similarity without embeddings ---------- */

const STOP = new Set(["and", "with", "the", "a", "of", "in", "on", "to", "an", "or", "music", "sound", "sounds"]);
/** Word stems, so "melancholy"/"melancholic" or "synth"/"synthesizer" can match. */
export function stems(list: string[]): Set<string> {
  const out = new Set<string>();
  for (const phrase of list)
    for (const w of phrase.toLowerCase().split(/[^a-z0-9]+/))
      if (w.length > 2 && !STOP.has(w)) out.add(w.slice(0, 5));
  return out;
}

function overlap(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 || b.size === 0) return 0;
  let n = 0;
  for (const x of a) if (b.has(x)) n++;
  return n / (a.size + b.size - n);
}

/**
 * How alike two songs sound, from Gemini's listening notes alone (used when
 * embeddings are unavailable): the audio numbers (energy, valence, danceability,
 * acousticness, tempo) plus word overlap of moods, genres and instruments.
 * Raw value in 0..1; see FEATURE_RANGE for how it maps to "similarity".
 */
export function featureSimilarity(a: SongAnalysis, b: SongAnalysis): number {
  const tempo = Math.min(1, Math.abs(a.tempoBpm - b.tempoBpm) / 60);
  const numeric =
    1 -
    (Math.abs(a.energy - b.energy) +
      Math.abs(a.valence - b.valence) +
      Math.abs(a.danceability - b.danceability) +
      Math.abs(a.acousticness - b.acousticness) +
      tempo) /
      5;
  return (
    0.45 * numeric +
    0.25 * overlap(stems(a.moods), stems(b.moods)) +
    0.2 * overlap(stems(a.genres), stems(b.genres)) +
    0.1 * overlap(stems([...a.instruments, a.vocals]), stems([...b.instruments, b.vocals]))
  );
}

/** featureSimilarity → [0,1], like COSINE_RANGE for embeddings. Calibrated on real rounds (see README). */
export const FEATURE_RANGE = { floor: 0.35, ceil: 0.75 } as const;

export function featureScore(raw: number): number {
  return Math.min(1, Math.max(0, (raw - FEATURE_RANGE.floor) / (FEATURE_RANGE.ceil - FEATURE_RANGE.floor)));
}

/* ---------- Embedding text ---------- */

const band = (x: number, low: string, mid: string, high: string) => (x < 0.35 ? low : x < 0.65 ? mid : high);

export function tempoWord(bpm: number): string {
  return bpm < 85 ? "slow" : bpm < 112 ? "mid-tempo" : bpm < 135 ? "upbeat" : "fast";
}

/**
 * The text we embed for a song: only how it sounds and feels. No title, artist or
 * popularity, so two songs are "close" when they sound and feel alike.
 */
export function songFingerprint(a: SongAnalysis): string {
  return [
    `Music: ${a.genres.join(", ") || "unknown genre"}.`,
    `${tempoWord(a.tempoBpm)} (~${a.tempoBpm} BPM), ${a.key}.`,
    `${band(a.energy, "low energy", "medium energy", "high energy")}, ${band(a.valence, "dark or sad", "bittersweet", "bright and happy")}, ${band(a.danceability, "not for dancing", "some groove", "very danceable")}, ${band(a.acousticness, "electronic, produced", "mix of acoustic and electronic", "mostly acoustic")}.`,
    `Instruments: ${a.instruments.join(", ")}.`,
    `Vocals: ${a.vocals}.`,
    `Production: ${a.production}.`,
    `Moods: ${a.moods.join(", ")}.`,
    `Evokes: ${a.evokes}`,
  ].join(" ");
}

/** "3:42" */
export function formatDuration(sec: number): string {
  if (!(sec > 0)) return "";
  return `${Math.floor(sec / 60)}:${String(Math.round(sec % 60)).padStart(2, "0")}`;
}

/**
 * LLM rerank: pure prompt building, response validation and score adjustment.
 * The Gemini call itself lives in lib/server/llm.ts; everything here is testable.
 */
import { z } from "zod";
import type { Title, TitleKey } from "./types";

export const MAX_ADJUSTMENT = 10;
export const MAX_REASON_WORDS = 12;
/** How many top-scored candidates go to the LLM. */
export const RERANK_POOL = 20;

export interface RerankInput {
  path: Title[];
  /** What the user said they like (may be empty). */
  intent: string;
  candidates: { title: Title; score: number }[];
  /** Titles the user marked "Not for me" (may be empty). */
  disliked?: Title[];
  /** The first `seedCount` path entries are a starting playlist (songs mode). */
  seedCount?: number;
}

export interface RerankItem {
  adjustment: number;
  reason: string;
}

export interface RerankResult {
  summary: string;
  items: Map<TitleKey, RerankItem>;
}

/* ---------- Prompt ---------- */

export function oneLine(t: Title, max: number): string {
  if (t.mediaType === "song") return clip(songLine(t), max);
  const text = t.tagline || t.overview.split(/(?<=[.!?])\s/)[0] || t.overview;
  return clip(text.replace(/\s+/g, " ").trim(), max);
}

export function clip(s: string, max: number): string {
  return s.length <= max ? s : s.slice(0, max - 1).trimEnd() + "…";
}

export function label(t: Title): string {
  if (t.mediaType === "song") return `${t.title} by ${t.subtitle ?? t.song?.artist ?? "unknown"} (${[t.year, "song"].filter(Boolean).join(", ")})`;
  return `${t.title} (${[t.year, t.mediaType === "tv" ? "TV" : "film"].filter(Boolean).join(", ")})`;
}

/** How a song sounds, in one line (from Gemini's listening notes). */
export function songLine(t: Title): string {
  const a = t.song?.analysis;
  if (!a) return t.genres.length ? `${t.genres.join(", ")} (not listened to)` : "(no audio notes)";
  return `${a.moods.slice(0, 4).join(", ")}; ~${a.tempoBpm} BPM; ${a.instruments.slice(0, 3).join(", ")}; ${a.vocals}; evokes: ${a.evokes}`;
}

export const SYSTEM_INSTRUCTION = `You are the reranking step of a movie and TV recommender.
The user started from one title and kept clicking titles they liked; that ordered path (oldest first) is their taste.
They may also have said, in their own words, what they like, and marked some titles "not for me".
For each candidate, judge how well it fits the WHOLE path and their stated likes (recent picks matter most).
Push down candidates that resemble a "not for me" title in the ways it differs from the path (not merely for sharing the path's theme).
Return:
- "adjustment": an integer from -10 to 10 added to the candidate's current score. Most should be small (-3..3). Use large values only for clear mismatches or clear standouts the score missed. Do not raise everything.
- "reason": at most 12 words, specific and concrete, about why it fits (or doesn't) this path. Lowercase fragments, no title names, no hype. Example: "nostalgic summer job, awkward lead, bittersweet ending".
- "summary": one sentence, second person, about what they seem to be looking for (e.g. "You're after slow-burn crime stories about ordinary people breaking bad.").
Use each candidate's "id" exactly as given.`;

export const SONG_SYSTEM_INSTRUCTION = `You are the reranking step of a music recommender that matches songs by how they SOUND and FEEL.
The user started from one song (or a playlist of songs, whose shared vibe is the starting point) and kept clicking songs they liked; that ordered path (oldest first) is their taste.
Each song comes with notes from listening to it (moods, tempo, instruments, vocals, what it evokes).
They may also have said what they love (a sound, a feeling, a memory), and marked some songs "not for me".
For each candidate, judge how well its sound and emotional feel fit the WHOLE path and their stated likes (recent picks matter most). Ignore fame and artist reputation.
Push down candidates that resemble a "not for me" song in the ways it differs from the path.
Return:
- "adjustment": an integer from -10 to 10 added to the candidate's current score. Most should be small (-3..3). Do not raise everything.
- "reason": at most 12 words about the sound or feeling it shares (or lacks). Lowercase fragments, no song or artist names, no hype. Example: "same hushed falsetto, wintry reverb, slow-building ache".
- "summary": one sentence, second person, about the sound and feeling they're chasing (e.g. "You're after hushed, wintry folk that swells into something cathartic.").
Use each candidate's "id" exactly as given.`;

/** Path lines; a starting playlist is listed as one group (all equally important). */
export function pathLines(path: Title[], seedCount = 1, max = 140): string[] {
  if (seedCount <= 1) return ["PATH (oldest first):", ...path.map((t, i) => `${i + 1}. ${label(t)}: ${oneLine(t, max)}`)];
  const seeds = path.slice(0, seedCount);
  const picks = path.slice(seedCount);
  return [
    "STARTING PLAYLIST (one starting point: their shared vibe matters, all equally):",
    ...seeds.map((t) => `- ${label(t)}: ${oneLine(t, Math.min(max, 110))}`),
    "",
    picks.length ? "PICKS AFTER THE PLAYLIST (oldest first):" : "PICKS AFTER THE PLAYLIST: (none yet)",
    ...picks.map((t, i) => `${i + 1}. ${label(t)}: ${oneLine(t, max)}`),
  ];
}

export function buildRerankPrompt({ path, intent, candidates, disliked = [], seedCount = 1 }: RerankInput): string {
  const lines = [
    ...pathLines(path, seedCount),
    "",
    `STATED LIKES: ${intent.trim() ? clip(intent.trim(), 300) : "(none given)"}`,
    ...(disliked.length ? ["", "NOT FOR ME:", ...disliked.slice(-10).map((t) => `- ${label(t)}: ${oneLine(t, 120)}`)] : []),
    "",
    "CANDIDATES:",
    ...candidates.map(
      ({ title: t, score }) =>
        `- id=${t.key} | ${label(t)} | ${t.genres.slice(0, 3).join(", ") || "n/a"} | score ${score} | ${oneLine(t, 160)}`,
    ),
  ];
  return lines.join("\n");
}

/** JSON schema sent to Gemini (structured output). */
export const RERANK_JSON_SCHEMA = {
  type: "object",
  properties: {
    summary: { type: "string" },
    candidates: {
      type: "array",
      items: {
        type: "object",
        properties: {
          id: { type: "string" },
          adjustment: { type: "integer" },
          reason: { type: "string" },
        },
        required: ["id", "adjustment", "reason"],
      },
    },
  },
  required: ["summary", "candidates"],
} as const;

/* ---------- Validation ---------- */

const ResponseSchema = z.object({
  summary: z.string().min(1).max(400),
  candidates: z
    .array(
      z.object({
        id: z.string(),
        adjustment: z.number().finite(),
        reason: z.string(),
      }),
    )
    .max(100),
});

export function clampAdjustment(n: number): number {
  return Math.max(-MAX_ADJUSTMENT, Math.min(MAX_ADJUSTMENT, Math.round(n)));
}

export function trimReason(s: string): string {
  const words = s.replace(/\s+/g, " ").replace(/^["'“]|["'”]$/g, "").trim().split(" ").filter(Boolean);
  const out = words.slice(0, MAX_REASON_WORDS).join(" ");
  return words.length > MAX_REASON_WORDS ? out.replace(/[,;:.]$/, "") : out;
}

/**
 * Validate the model's JSON. Unknown ids are dropped, adjustments clamped to
 * ±10, reasons trimmed to 12 words. Throws if the shape is wrong (caller falls back).
 */
export function parseRerankResponse(raw: unknown, validKeys: Iterable<TitleKey>): RerankResult {
  const data = ResponseSchema.parse(raw);
  const valid = new Set(validKeys);
  const items = new Map<TitleKey, RerankItem>();
  for (const c of data.candidates) {
    const key = c.id.trim() as TitleKey;
    if (!valid.has(key) || items.has(key)) continue;
    items.set(key, { adjustment: clampAdjustment(c.adjustment), reason: trimReason(c.reason) });
  }
  return { summary: clip(data.summary.trim(), 240), items };
}

/* ---------- Applying ---------- */

export interface Adjustable {
  key: TitleKey;
  score: number;
  raw: number;
}

/**
 * Add each candidate's LLM adjustment to its score (clamped 0..100) and re-sort.
 * Candidates the LLM didn't return keep their score. Returns new objects.
 */
export function applyAdjustments<T extends Adjustable>(
  scored: T[],
  items: Map<TitleKey, RerankItem>,
): (T & { llm: number; reason?: string })[] {
  return scored
    .map((s) => {
      const it = items.get(s.key);
      const llm = it?.adjustment ?? 0;
      return { ...s, score: Math.max(0, Math.min(100, s.score + llm)), llm, ...(it?.reason ? { reason: it.reason } : {}) };
    })
    .sort((a, b) => b.score - a.score || b.raw - a.raw || a.key.localeCompare(b.key));
}

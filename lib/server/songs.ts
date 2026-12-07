import "server-only";
import pLimit from "p-limit";
import { LLM, SEARCH_MAX_RESULTS, SONGS } from "../config";
import {
  ANALYSIS_JSON_SCHEMA,
  ANALYSIS_SYSTEM_INSTRUCTION,
  buildAnalysisPrompt,
  normalizeTrack,
  normalizeTrackSummary,
  parseAnalysisResponse,
  songIdentity,
  type RawDeezerTrack,
} from "../songs";
import type { SongAnalysis, Title, TitleSummary } from "../types";
import { cacheGet, cacheSet } from "./cache";
import { albumGenres, downloadPreview, getTrack, searchTracks } from "./deezer";
import { generateJson, type InputPart } from "./llm";

/**
 * Songs: Deezer metadata + Gemini listening to each 30-second preview.
 * The listening notes are cached forever (a recording doesn't change), so each
 * song is listened to once per model, ever.
 */

const chatModel = () => process.env.GEMINI_CHAT_MODEL?.trim() || LLM.model;
const analysisKey = (id: number) => `songaudio:v1:${chatModel()}:${id}`;
const analysisLimit = pLimit(SONGS.analysisConcurrency);

/** Listening notes already on file (never triggers a new listen). */
export const cachedAnalysis = async (id: number): Promise<SongAnalysis | null> =>
  (await cacheGet<SongAnalysis>(analysisKey(id))) ?? null;

/** Song ids being listened to right now, so concurrent rounds never pay twice. */
const inflight = new Map<number, Promise<SongAnalysis | null>>();

export async function searchSongs(q: string): Promise<TitleSummary[]> {
  const raw = await searchTracks(q);
  const seen = new Set<string>();
  const out: TitleSummary[] = [];
  for (const t of raw) {
    if (t.readable === false || !t.preview) continue;
    const s = normalizeTrackSummary(t);
    const id = songIdentity(s);
    if (seen.has(id)) continue;
    seen.add(id);
    out.push(s);
    if (out.length >= SEARCH_MAX_RESULTS) break;
  }
  return out;
}

/** Full songs, listened to (cache misses are analyzed in parallel batches). Order is kept; failures are dropped. */
export async function getSongs(ids: number[], { listen = true }: { listen?: boolean } = {}): Promise<Title[]> {
  const tracks = (await Promise.all(ids.map((id) => getTrack(id).catch(() => null)))).filter(
    (t): t is RawDeezerTrack => !!t,
  );
  const [genres, analyses] = await Promise.all([
    Promise.all(tracks.map((t) => (t.album?.id ? albumGenres(t.album.id) : Promise.resolve([])))),
    listen ? analyzeTracks(tracks) : Promise.resolve(new Map<number, SongAnalysis | null>()),
  ]);
  const notes = await Promise.all(tracks.map(async (t) => analyses.get(t.id) ?? (await cachedAnalysis(t.id))));
  return tracks.map((t, i) => normalizeTrack(t, genres[i], notes[i]));
}

export async function getSong(id: number): Promise<Title> {
  const [song] = await getSongs([id]);
  if (!song) throw new Error(`Song ${id} not found`);
  return song;
}

/** Listening notes for each track: cached, in flight, or newly analyzed. Never throws. */
export async function analyzeTracks(tracks: RawDeezerTrack[]): Promise<Map<number, SongAnalysis | null>> {
  const out = new Map<number, SongAnalysis | null>();
  const todo: RawDeezerTrack[] = [];
  const waiting: Promise<void>[] = [];
  const hits = await Promise.all(tracks.map((t) => cachedAnalysis(t.id)));
  for (const [i, t] of tracks.entries()) {
    if (out.has(t.id) || todo.includes(t)) continue;
    const hit = hits[i];
    if (hit) out.set(t.id, hit);
    else if (inflight.has(t.id)) waiting.push(inflight.get(t.id)!.then((a) => void out.set(t.id, a)));
    else if (!t.preview) out.set(t.id, null);
    else todo.push(t);
  }

  const batches: RawDeezerTrack[][] = [];
  for (let i = 0; i < todo.length; i += SONGS.clipsPerRequest) batches.push(todo.slice(i, i + SONGS.clipsPerRequest));
  for (const batch of batches) {
    const p = analysisLimit(() => analyzeBatch(batch));
    batch.forEach((t, i) => {
      const one = p.then((m) => m[i] ?? null);
      inflight.set(t.id, one);
      waiting.push(
        one.then((a) => {
          out.set(t.id, a);
          inflight.delete(t.id);
        }),
      );
    });
  }
  await Promise.all(waiting);
  return out;
}

/** One Gemini request with several clips. Returns analyses in batch order (null = couldn't listen). */
async function analyzeBatch(batch: RawDeezerTrack[]): Promise<(SongAnalysis | null)[]> {
  try {
    const clips = await Promise.all(batch.map((t) => downloadPreview(t.id).catch(() => null)));
    const present = batch.map((t, i) => ({ t, clip: clips[i] })).filter((x): x is { t: RawDeezerTrack; clip: Buffer } => !!x.clip);
    if (present.length === 0) return batch.map(() => null);

    const input: InputPart[] = [
      { type: "text", text: buildAnalysisPrompt(present.map(({ t }) => ({ title: t.title_short || t.title, artist: t.artist.name }))) },
      ...present.map(({ clip }) => ({ type: "audio" as const, data: clip.toString("base64"), mime_type: "audio/mp3" })),
    ];
    const call = () => generateJson("analysis", ANALYSIS_SYSTEM_INSTRUCTION, input, ANALYSIS_JSON_SCHEMA, SONGS.analysisTimeoutMs);
    // "High demand" (503) and per-minute limits (429 "retry in 7s") are momentary: retry once.
    // A daily limit says "retry in 4h…": give up and keep the song unheard for now.
    const raw = await call().catch(async (err: unknown) => {
      const msg = String(err);
      if (!/Gemini (429|503)/.test(msg)) throw err;
      const hint = /retry in ([\d.]+)s/i.exec(msg);
      const waitMs = hint ? Number(hint[1]) * 1000 + 500 : 1500 + Math.random() * 1500;
      if (/retry in \d+h/i.test(msg) || waitMs > 25_000) throw err;
      await new Promise((r) => setTimeout(r, waitMs));
      return call();
    });
    const parsed = parseAnalysisResponse(raw, present.length);
    const byId = new Map<number, SongAnalysis>();
    await Promise.all(
      present.map(({ t }, i) => {
        const a = parsed.get(i);
        if (!a) return;
        byId.set(t.id, a);
        return cacheSet(analysisKey(t.id), a, SONGS.ttl.analysis);
      }),
    );
    return batch.map((t) => byId.get(t.id) ?? null);
  } catch (err) {
    console.warn(`[songs] Gemini couldn't listen to ${batch.length} clip(s): ${err instanceof Error ? err.message : err}`);
    return batch.map(() => null);
  }
}

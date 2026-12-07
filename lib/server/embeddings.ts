import "server-only";
import { createHash } from "node:crypto";
import { EMBEDDING } from "../config";
import { fingerprint } from "../fingerprint";
import { normalize } from "../vectors";
import { songFingerprint } from "../songs";
import type { Kind, Title, TitleKey } from "../types";
import { vectorsGet, vectorsSet } from "./cache";
import { usageFromEmbedding } from "../usage";
import { env } from "./env";
import { logUsage } from "./usage";

/**
 * Gemini text embeddings for titles, cached forever in SQLite.
 *
 * Model: gemini-embedding-2 (current per Google's docs, Dec 2026). That model
 * rejects `taskType`; the task goes in the text as a prefix instead. The older
 * gemini-embedding-001 still takes `taskType`, so both are supported.
 */

const API = "https://generativelanguage.googleapis.com/v1beta";
const BATCH_SIZE = 100;

export class EmbeddingError extends Error {
  constructor(message: string, public readonly status?: number) {
    super(message);
    this.name = "EmbeddingError";
  }
}

const model = () => process.env.GEMINI_EMBED_MODEL?.trim() || EMBEDDING.model;
const usesTaskField = (m: string) => m.includes("embedding-001");

function inputText(m: string, text: string): string {
  return usesTaskField(m) ? text : `task: sentence similarity | query: ${text}`;
}

function cacheKey(m: string, text: string): string {
  const h = createHash("sha1").update(text).digest("hex").slice(0, 16);
  return `${m}:${EMBEDDING.dimensions}:${h}`;
}

async function embedBatch(m: string, texts: string[]): Promise<Float32Array[]> {
  const res = await fetch(`${API}/models/${m}:batchEmbedContents`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-goog-api-key": env.geminiKey() },
    body: JSON.stringify({
      requests: texts.map((t) => ({
        model: `models/${m}`,
        content: { parts: [{ text: inputText(m, t) }] },
        outputDimensionality: EMBEDDING.dimensions,
        ...(usesTaskField(m) ? { taskType: "SEMANTIC_SIMILARITY" } : {}),
      })),
    }),
    cache: "no-store",
  });
  if (!res.ok) {
    let detail = res.statusText;
    try {
      detail = ((await res.json()) as { error?: { message?: string } }).error?.message ?? detail;
    } catch {
      /* ignore */
    }
    throw new EmbeddingError(`Gemini embeddings ${res.status}: ${detail}`, res.status);
  }
  const body = (await res.json()) as { embeddings?: { values?: number[] }[]; usageMetadata?: unknown };
  logUsage("embed", m, usageFromEmbedding(body.usageMetadata));
  const list = body.embeddings ?? [];
  if (list.length !== texts.length) throw new EmbeddingError(`Expected ${texts.length} embeddings, got ${list.length}`);
  // Normalize ourselves so cosine == dot regardless of model behaviour.
  return list.map((e) => normalize(Float32Array.from(e.values ?? [])));
}

/** Embed arbitrary texts (cached by model + dims + text hash); returns vectors in input order. */
export async function embedTexts(texts: string[]): Promise<Float32Array[]> {
  const m = model();
  const keys = texts.map((t) => cacheKey(m, t));
  const cached = await vectorsGet([...new Set(keys)]);
  const missing = [...new Map(texts.map((t, i) => [keys[i], t])).entries()].filter(([k]) => !cached.has(k));
  for (let i = 0; i < missing.length; i += BATCH_SIZE) {
    const chunk = missing.slice(i, i + BATCH_SIZE);
    const vecs = await embedBatch(m, chunk.map(([, t]) => t));
    const entries: [string, Float32Array][] = chunk.map(([k], j) => [k, vecs[j]]);
    await vectorsSet(entries);
    for (const [k, v] of entries) cached.set(k, v);
  }
  return keys.map((k) => cached.get(k)!);
}

/** Embed each title's fingerprint; only cache misses hit the API. */
export async function embedTitles(titles: Title[]): Promise<Map<TitleKey, Float32Array>> {
  const vecs = await embedTexts(titles.map(fingerprint));
  return new Map(titles.map((t, i) => [t.key, vecs[i]]));
}

/** Embed songs by how they sound (Gemini's listening notes). Songs without notes are left out. */
export async function embedSongs(songs: Title[]): Promise<Map<TitleKey, Float32Array>> {
  const heard = songs.filter((s) => s.song?.analysis);
  const vecs = await embedTexts(heard.map((s) => songFingerprint(s.song!.analysis!)));
  return new Map(heard.map((s, i) => [s.key, vecs[i]]));
}

/** Embed what the user said they like, phrased like a viewer's (or listener's) request. */
export async function embedIntent(intent: string, kind: Kind = "screen"): Promise<Float32Array | undefined> {
  const text = intent.trim();
  if (!text) return undefined;
  const [vec] = await embedTexts([`${kind === "song" ? "What I want to listen to" : "What I want to watch"}: ${text}`]);
  return vec;
}

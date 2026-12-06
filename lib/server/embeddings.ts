import "server-only";
import { createHash } from "node:crypto";
import { EMBEDDING } from "../config";
import { fingerprint } from "../fingerprint";
import { normalize } from "../vectors";
import type { Title, TitleKey } from "../types";
import { vectorsGet, vectorsSet } from "./cache";
import { env } from "./env";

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
  const body = (await res.json()) as { embeddings?: { values?: number[] }[] };
  const list = body.embeddings ?? [];
  if (list.length !== texts.length) throw new EmbeddingError(`Expected ${texts.length} embeddings, got ${list.length}`);
  // Normalize ourselves so cosine == dot regardless of model behaviour.
  return list.map((e) => normalize(Float32Array.from(e.values ?? [])));
}

/** Embed each title's fingerprint; only cache misses hit the API. */
export async function embedTitles(titles: Title[]): Promise<Map<TitleKey, Float32Array>> {
  const m = model();
  const texts = new Map(titles.map((t) => [t.key, fingerprint(t)]));
  const keyFor = new Map([...texts].map(([k, text]) => [k, cacheKey(m, text)]));
  const cached = vectorsGet([...new Set(keyFor.values())]);

  const missing = [...texts].filter(([k]) => !cached.has(keyFor.get(k)!));
  for (let i = 0; i < missing.length; i += BATCH_SIZE) {
    const chunk = missing.slice(i, i + BATCH_SIZE);
    const vecs = await embedBatch(m, chunk.map(([, text]) => text));
    const entries: [string, Float32Array][] = chunk.map(([k], j) => [keyFor.get(k)!, vecs[j]]);
    vectorsSet(entries);
    for (const [ck, v] of entries) cached.set(ck, v);
  }

  const out = new Map<TitleKey, Float32Array>();
  for (const [k, ck] of keyFor) {
    const v = cached.get(ck);
    if (v) out.set(k, v);
  }
  return out;
}

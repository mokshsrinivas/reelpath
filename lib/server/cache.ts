import "server-only";
import { createClient, type Client } from "@libsql/client";
import Database from "better-sqlite3";
import fs from "node:fs";
import path from "node:path";

/**
 * Two-tier key/value cache for API responses, Gemini results and embeddings.
 *
 *   1. Local SQLite (better-sqlite3): .cache/reelpath.sqlite locally, /tmp on Vercel.
 *      Fast and synchronous, but on Vercel it is per-instance and lost on cold starts.
 *   2. Turso (libSQL), when TURSO_DATABASE_URL is set: permanent and shared by every
 *      instance and by local dev, so each title, listen and embedding is paid for once.
 *
 * Reads check local first, then Turso (copying hits down to local). Writes go to both;
 * entries living under an hour (signed preview URLs) stay local only. Turso is best
 * effort: if it is unreachable the app runs on the local tier and logs a warning.
 */

const DB_PATH = process.env.VERCEL
  ? path.join("/tmp", "reelpath.sqlite")
  : path.join(process.cwd(), ".cache", "reelpath.sqlite");

/** Entries shorter-lived than this aren't worth a round trip to Turso. */
const REMOTE_MIN_TTL_SECONDS = 60 * 60;
/** After a Turso error, skip it for this long instead of slowing every request. */
const REMOTE_BACKOFF_MS = 60_000;
/** Max keys per `IN (…)` query. */
const REMOTE_CHUNK = 100;

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS http_cache (
     key        TEXT PRIMARY KEY,
     value      TEXT NOT NULL,
     expires_at INTEGER NOT NULL
   )`,
  `CREATE TABLE IF NOT EXISTS embeddings (
     key TEXT PRIMARY KEY,
     vec BLOB NOT NULL
   )`,
];

/* ---------- Local tier ---------- */

type CacheDb = Database.Database;

// Survive Next.js dev hot reloads without opening new handles each time.
const g = globalThis as unknown as {
  __reelpathDb?: CacheDb;
  __reelpathRemote?: { client: Client; ready: Promise<void> } | null;
  __reelpathRemoteDownUntil?: number;
};

// Per module instance: a hot reload re-runs the (idempotent) schema on the reused handle.
let schemaReady = false;

function db(): CacheDb {
  if (!g.__reelpathDb) {
    fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });
    const conn = new Database(DB_PATH);
    conn.pragma("journal_mode = WAL");
    g.__reelpathDb = conn;
  }
  const conn = g.__reelpathDb;
  if (!schemaReady) {
    for (const sql of SCHEMA) conn.exec(sql);
    schemaReady = true;
  }
  return conn;
}

function localGetRow(key: string): { value: string; expires_at: number } | undefined {
  return db().prepare("SELECT value, expires_at FROM http_cache WHERE key = ?").get(key) as
    | { value: string; expires_at: number }
    | undefined;
}

function localSetRow(key: string, value: string, expiresAt: number): void {
  db()
    .prepare(
      "INSERT INTO http_cache (key, value, expires_at) VALUES (?, ?, ?) " +
        "ON CONFLICT(key) DO UPDATE SET value = excluded.value, expires_at = excluded.expires_at",
    )
    .run(key, value, expiresAt);
}

/* ---------- Remote tier (Turso) ---------- */

function remote(): Client | null {
  if (g.__reelpathRemote === undefined) {
    const url = process.env.TURSO_DATABASE_URL?.trim();
    if (!url) {
      g.__reelpathRemote = null;
    } else {
      const client = createClient({ url, authToken: process.env.TURSO_AUTH_TOKEN?.trim() || undefined });
      const ready = client.batch(SCHEMA, "write").then(() => undefined);
      g.__reelpathRemote = { client, ready };
      ready.catch((err) => remoteFailed("setup", err));
    }
  }
  if (!g.__reelpathRemote || Date.now() < (g.__reelpathRemoteDownUntil ?? 0)) return null;
  return g.__reelpathRemote.client;
}

/** Run a Turso operation; any failure is logged and treated as "no remote result". */
async function withRemote<T>(what: string, op: (c: Client) => Promise<T>): Promise<T | undefined> {
  const client = remote();
  if (!client) return undefined;
  try {
    await g.__reelpathRemote!.ready;
    return await op(client);
  } catch (err) {
    remoteFailed(what, err);
    return undefined;
  }
}

function remoteFailed(what: string, err: unknown): void {
  g.__reelpathRemoteDownUntil = Date.now() + REMOTE_BACKOFF_MS;
  if (g.__reelpathRemote) {
    // Retry the schema on the next attempt (the failure may have been setup itself).
    const client = g.__reelpathRemote.client;
    g.__reelpathRemote.ready = client.batch(SCHEMA, "write").then(() => undefined);
    g.__reelpathRemote.ready.catch(() => {});
  }
  console.warn(`[cache] Turso ${what} failed; using the local cache for a minute: ${err instanceof Error ? err.message : err}`);
}

/** Whether a permanent (Turso) tier is configured. */
export const hasRemoteCache = () => !!process.env.TURSO_DATABASE_URL?.trim();

/* ---------- Key/value API ---------- */

export async function cacheGet<T>(key: string): Promise<T | undefined> {
  const now = Date.now();
  const local = localGetRow(key);
  if (local && local.expires_at >= now) return JSON.parse(local.value) as T;

  const rs = await withRemote("read", (c) =>
    c.execute({ sql: "SELECT value, expires_at FROM http_cache WHERE key = ?", args: [key] }),
  );
  const row = rs?.rows[0];
  if (!row) return undefined;
  const expiresAt = Number(row.expires_at);
  if (expiresAt < now) return undefined;
  const value = String(row.value);
  localSetRow(key, value, expiresAt);
  return JSON.parse(value) as T;
}

export async function cacheSet(key: string, value: unknown, ttlSeconds: number): Promise<void> {
  const json = JSON.stringify(value);
  const expiresAt = Date.now() + ttlSeconds * 1000;
  localSetRow(key, json, expiresAt);
  if (ttlSeconds < REMOTE_MIN_TTL_SECONDS) return;
  await withRemote("write", async (c) => {
    await c.execute({
      sql:
        "INSERT INTO http_cache (key, value, expires_at) VALUES (?, ?, ?) " +
        "ON CONFLICT(key) DO UPDATE SET value = excluded.value, expires_at = excluded.expires_at",
      args: [key, json, expiresAt],
    });
    // Now and then, clear expired rows so the database doesn't grow forever.
    if (Math.random() < 0.005) await c.execute({ sql: "DELETE FROM http_cache WHERE expires_at < ?", args: [Date.now()] });
  });
}

/** Collapse concurrent identical requests so one title is never fetched twice at once. */
const inflight = new Map<string, Promise<unknown>>();

export async function cached<T>(key: string, ttlSeconds: number, load: () => Promise<T>): Promise<T> {
  const pending = inflight.get(key);
  if (pending) return pending as Promise<T>;
  const p = (async () => {
    const hit = await cacheGet<T>(key);
    if (hit !== undefined) return hit;
    const value = await load();
    await cacheSet(key, value, ttlSeconds);
    return value;
  })().finally(() => inflight.delete(key));
  inflight.set(key, p);
  return p;
}

/* ---------- Embedding vectors (never expire: keyed by model + dims + text hash) ---------- */

function toVec(bytes: Uint8Array): Float32Array {
  // Copy into an aligned buffer; stored bytes may not be 4-byte aligned.
  const copy = new Uint8Array(bytes);
  return new Float32Array(copy.buffer, copy.byteOffset, copy.byteLength / 4);
}

const toBytes = (v: Float32Array) => new Uint8Array(v.buffer, v.byteOffset, v.byteLength);

export async function vectorsGet(keys: string[]): Promise<Map<string, Float32Array>> {
  const out = new Map<string, Float32Array>();
  if (keys.length === 0) return out;
  const stmt = db().prepare("SELECT vec FROM embeddings WHERE key = ?");
  for (const k of keys) {
    const row = stmt.get(k) as { vec: Buffer } | undefined;
    if (row) out.set(k, toVec(row.vec));
  }

  const missing = keys.filter((k) => !out.has(k));
  const found: [string, Float32Array][] = [];
  for (let i = 0; i < missing.length; i += REMOTE_CHUNK) {
    const chunk = missing.slice(i, i + REMOTE_CHUNK);
    const rs = await withRemote("read", (c) =>
      c.execute({ sql: `SELECT key, vec FROM embeddings WHERE key IN (${chunk.map(() => "?").join(",")})`, args: chunk }),
    );
    if (!rs) break;
    for (const row of rs.rows) {
      const vec = toVec(new Uint8Array(row.vec as ArrayBuffer));
      found.push([String(row.key), vec]);
      out.set(String(row.key), vec);
    }
  }
  if (found.length) vectorsSetLocal(found);
  return out;
}

function vectorsSetLocal(entries: [string, Float32Array][]): void {
  const stmt = db().prepare("INSERT OR REPLACE INTO embeddings (key, vec) VALUES (?, ?)");
  db().transaction(() => {
    for (const [k, v] of entries) stmt.run(k, Buffer.from(v.buffer, v.byteOffset, v.byteLength));
  })();
}

export async function vectorsSet(entries: [string, Float32Array][]): Promise<void> {
  if (entries.length === 0) return;
  vectorsSetLocal(entries);
  for (let i = 0; i < entries.length; i += REMOTE_CHUNK) {
    const chunk = entries.slice(i, i + REMOTE_CHUNK);
    const ok = await withRemote("write", (c) =>
      c.batch(
        chunk.map(([k, v]) => ({ sql: "INSERT OR REPLACE INTO embeddings (key, vec) VALUES (?, ?)", args: [k, toBytes(v)] })),
        "write",
      ),
    );
    if (!ok) break;
  }
}

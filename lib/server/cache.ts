import "server-only";
import Database from "better-sqlite3";
import fs from "node:fs";
import path from "node:path";

/**
 * Tiny SQLite key/value cache for TMDB responses (and, later, embeddings).
 * Locally it lives in .cache/reelpath.sqlite (gitignored). On Vercel the project folder is
 * read-only, so it lives in /tmp: a per-instance cache that resets on cold starts.
 */

const DB_PATH = process.env.VERCEL
  ? path.join("/tmp", "reelpath.sqlite")
  : path.join(process.cwd(), ".cache", "reelpath.sqlite");

type CacheDb = Database.Database;

// Survive Next.js dev hot reloads without opening a new handle each time.
const globalForDb = globalThis as unknown as { __reelpathDb?: CacheDb };

// Per module instance: a hot reload re-runs the (idempotent) schema on the reused handle.
let schemaReady = false;

function db(): CacheDb {
  if (!globalForDb.__reelpathDb) {
    fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });
    const conn = new Database(DB_PATH);
    conn.pragma("journal_mode = WAL");
    globalForDb.__reelpathDb = conn;
  }
  const conn = globalForDb.__reelpathDb;
  if (schemaReady) return conn;
  conn.exec(`
    CREATE TABLE IF NOT EXISTS http_cache (
      key        TEXT PRIMARY KEY,
      value      TEXT NOT NULL,
      expires_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS embeddings (
      key TEXT PRIMARY KEY,
      vec BLOB NOT NULL
    );
  `);
  schemaReady = true;
  return conn;
}

export function cacheGet<T>(key: string): T | undefined {
  const row = db()
    .prepare("SELECT value, expires_at FROM http_cache WHERE key = ?")
    .get(key) as { value: string; expires_at: number } | undefined;
  if (!row) return undefined;
  if (row.expires_at < Date.now()) return undefined;
  return JSON.parse(row.value) as T;
}

export function cacheSet(key: string, value: unknown, ttlSeconds: number): void {
  db()
    .prepare(
      "INSERT INTO http_cache (key, value, expires_at) VALUES (?, ?, ?) " +
        "ON CONFLICT(key) DO UPDATE SET value = excluded.value, expires_at = excluded.expires_at",
    )
    .run(key, JSON.stringify(value), Date.now() + ttlSeconds * 1000);
}

/** Collapse concurrent identical requests so one title is never fetched twice at once. */
const inflight = new Map<string, Promise<unknown>>();

export async function cached<T>(key: string, ttlSeconds: number, load: () => Promise<T>): Promise<T> {
  const hit = cacheGet<T>(key);
  if (hit !== undefined) return hit;
  const pending = inflight.get(key);
  if (pending) return pending as Promise<T>;
  const p = load()
    .then((value) => {
      cacheSet(key, value, ttlSeconds);
      return value;
    })
    .finally(() => inflight.delete(key));
  inflight.set(key, p);
  return p;
}

/* ---------- Embedding vectors (never expire: keyed by model + dims + text hash) ---------- */

export function vectorsGet(keys: string[]): Map<string, Float32Array> {
  const out = new Map<string, Float32Array>();
  if (keys.length === 0) return out;
  const stmt = db().prepare("SELECT vec FROM embeddings WHERE key = ?");
  for (const k of keys) {
    const row = stmt.get(k) as { vec: Buffer } | undefined;
    if (row) {
      // Copy into an aligned buffer; the SQLite Buffer may not be 4-byte aligned.
      const bytes = new Uint8Array(row.vec);
      out.set(k, new Float32Array(bytes.buffer, bytes.byteOffset, bytes.byteLength / 4));
    }
  }
  return out;
}

export function vectorsSet(entries: [string, Float32Array][]): void {
  const stmt = db().prepare("INSERT OR REPLACE INTO embeddings (key, vec) VALUES (?, ?)");
  db().transaction(() => {
    for (const [k, v] of entries) stmt.run(k, Buffer.from(v.buffer, v.byteOffset, v.byteLength));
  })();
}

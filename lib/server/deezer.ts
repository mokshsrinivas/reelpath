import "server-only";
import pLimit from "p-limit";
import { SONGS } from "../config";
import type { RawDeezerTrack } from "../songs";
import { cached } from "./cache";

/**
 * Deezer public API (no key needed). Used for song search, metadata, "similar"
 * lists and 30-second previews. Limit: 50 requests / 5 s per IP, so stay polite.
 * Preview URLs are signed and expire after ~15 minutes: never store them; the
 * client plays them through /api/songs/preview/[id], which fetches a fresh one.
 */

const API = "https://api.deezer.com";
const limit = pLimit(SONGS.deezerConcurrency);

export class DeezerError extends Error {
  constructor(message: string, public readonly status: number) {
    super(message);
    this.name = "DeezerError";
  }
}

interface DeezerErrorBody {
  error?: { type?: string; message?: string; code?: number };
}

async function rawFetch<T>(path: string, attempt = 0): Promise<T> {
  const res = await limit(() => fetch(API + path, { cache: "no-store", signal: AbortSignal.timeout(10_000) }));
  if (!res.ok) throw new DeezerError(`Deezer ${res.status} for ${path}`, res.status);
  const body = (await res.json()) as T & DeezerErrorBody;
  if (body.error) {
    // Code 4 = quota exceeded: back off and retry a couple of times.
    if (body.error.code === 4 && attempt < 3) {
      await new Promise((r) => setTimeout(r, 1000 * 2 ** attempt));
      return rawFetch<T>(path, attempt + 1);
    }
    const status = body.error.code === 800 ? 404 : 502;
    throw new DeezerError(`Deezer error for ${path}: ${body.error.message ?? body.error.type}`, status);
  }
  return body;
}

const get = <T>(path: string, ttl: number) => cached<T>(`deezer:${path}`, ttl, () => rawFetch<T>(path));

export async function searchTracks(q: string): Promise<RawDeezerTrack[]> {
  const body = await get<{ data?: RawDeezerTrack[] }>(`/search?q=${encodeURIComponent(q)}&limit=25`, SONGS.ttl.search);
  return body.data ?? [];
}

/** Full track (release date, contributors…). The preview URL in here is stale once cached. */
export function getTrack(id: number): Promise<RawDeezerTrack> {
  return get<RawDeezerTrack>(`/track/${id}`, SONGS.ttl.track);
}

/** A playable preview URL right now (Deezer signs them for ~15 min). */
export async function freshPreviewUrl(id: number): Promise<string | null> {
  const t = await cached<RawDeezerTrack>(`deezer:preview:${id}`, SONGS.ttl.preview, () => rawFetch(`/track/${id}`));
  return t.preview || null;
}

/** Deezer's "radio" for an artist: similar-sounding tracks across many artists. */
export async function artistRadio(artistId: number): Promise<RawDeezerTrack[]> {
  const body = await get<{ data?: RawDeezerTrack[] }>(`/artist/${artistId}/radio?limit=${SONGS.radioLimit}`, SONGS.ttl.lists);
  return body.data ?? [];
}

export async function artistTop(artistId: number, n: number): Promise<RawDeezerTrack[]> {
  const body = await get<{ data?: RawDeezerTrack[] }>(`/artist/${artistId}/top?limit=${n}`, SONGS.ttl.lists);
  return body.data ?? [];
}

export async function relatedArtists(artistId: number): Promise<{ id: number; name: string }[]> {
  const body = await get<{ data?: { id: number; name: string }[] }>(
    `/artist/${artistId}/related?limit=${SONGS.relatedArtists}`,
    SONGS.ttl.lists,
  );
  return body.data ?? [];
}

/** Album genres (e.g. "Alternative", "Electro"). Deezer tags albums, not tracks. */
export async function albumGenres(albumId: number): Promise<string[]> {
  try {
    const body = await get<{ genres?: { data?: { name: string }[] } }>(`/album/${albumId}`, SONGS.ttl.track);
    return (body.genres?.data ?? []).map((g) => g.name);
  } catch {
    return [];
  }
}

/** Download a preview clip (MP3, ~30 s, ~0.5 MB). */
export async function downloadPreview(id: number): Promise<Buffer | null> {
  const url = await freshPreviewUrl(id);
  if (!url) return null;
  const res = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(15_000) });
  if (!res.ok) return null;
  return Buffer.from(await res.arrayBuffer());
}

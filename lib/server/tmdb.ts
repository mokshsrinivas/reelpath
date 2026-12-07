import "server-only";
import pLimit from "p-limit";
import { cached } from "./cache";
import { env } from "./env";
import { MIN_VOTE_COUNT, SEARCH_MAX_RESULTS, TMDB_CONCURRENCY, TTL, WATCH_REGION } from "../config";
import type { Filters } from "../filters";
import {
  normalizeDetails,
  normalizeSearchResults,
  normalizeSummary,
  rankSearchResults,
  type RawDetails,
  type RawListItem,
} from "../tmdb-normalize";
import type { ScreenType, Title, TitleSummary } from "../types";

const API = "https://api.themoviedb.org/3";

export class TmdbError extends Error {
  constructor(
    message: string,
    public readonly status: number,
  ) {
    super(message);
    this.name = "TmdbError";
  }
}

/** Shared across all requests in this server process. */
const limit = pLimit(TMDB_CONCURRENCY);

/**
 * TMDB accepts either a v3 API key (query param) or a v4 "API Read Access Token" (Bearer).
 * Support both: read tokens are JWTs and start with "eyJ".
 */
function authorize(url: URL): HeadersInit {
  const key = env.tmdbKey();
  if (key.startsWith("eyJ")) return { Authorization: `Bearer ${key}`, accept: "application/json" };
  url.searchParams.set("api_key", key);
  return { accept: "application/json" };
}

async function rawFetch<T>(path: string, params: Record<string, string>, attempt = 0): Promise<T> {
  const url = new URL(API + path);
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
  const headers = authorize(url);

  const res = await limit(() => fetch(url, { headers, cache: "no-store" }));

  if (res.status === 429 && attempt < 3) {
    const retryAfter = Number(res.headers.get("retry-after")) || 2 ** attempt;
    await new Promise((r) => setTimeout(r, retryAfter * 1000));
    return rawFetch<T>(path, params, attempt + 1);
  }
  if (!res.ok) {
    let detail = res.statusText;
    try {
      const body = (await res.json()) as { status_message?: string };
      if (body.status_message) detail = body.status_message;
    } catch {
      /* ignore */
    }
    throw new TmdbError(`TMDB ${res.status} on ${path}: ${detail}`, res.status);
  }
  return (await res.json()) as T;
}

/** Cached GET. Cache key excludes the API key. */
function tmdbGet<T>(path: string, params: Record<string, string>, ttl: number): Promise<T> {
  const sorted = Object.keys(params)
    .sort()
    .map((k) => `${k}=${params[k]}`)
    .join("&");
  return cached(`tmdb:${path}?${sorted}`, ttl, () => rawFetch<T>(path, params));
}

/* ---------- Public API ---------- */

export async function searchTitles(query: string): Promise<TitleSummary[]> {
  const q = query.trim().toLowerCase();
  const data = await tmdbGet<{ results: RawListItem[] }>(
    "/search/multi",
    { query: q, include_adult: "false", language: "en-US", page: "1" },
    TTL.search,
  );
  return rankSearchResults(normalizeSearchResults(data.results), q).slice(0, SEARCH_MAX_RESULTS);
}

export async function getTitle(mediaType: ScreenType, id: number): Promise<Title> {
  const raw = await tmdbGet<RawDetails>(
    `/${mediaType}/${id}`,
    { language: "en-US", append_to_response: "keywords,credits,watch/providers,videos" },
    TTL.details,
  );
  return normalizeDetails(raw, mediaType, WATCH_REGION);
}

/** Fetch many titles with bounded concurrency (the limiter is shared). */
export function getTitles(refs: { mediaType: ScreenType; id: number }[]): Promise<Title[]> {
  return Promise.all(refs.map((r) => getTitle(r.mediaType, r.id)));
}

/** TMDB /recommendations and /similar for one title (used from Phase 2). */
export async function getRelated(
  mediaType: ScreenType,
  id: number,
  kind: "recommendations" | "similar",
): Promise<TitleSummary[]> {
  const data = await tmdbGet<{ results: RawListItem[] }>(
    `/${mediaType}/${id}/${kind}`,
    { language: "en-US", page: "1" },
    TTL.candidates,
  );
  // These endpoints return the same media type as the source title (media_type may be absent).
  return data.results.map((r) => normalizeSummary(r, (r.media_type as ScreenType) ?? mediaType));
}

/**
 * TMDB /discover for one keyword, most-voted first, pre-filtered by year and runtime.
 */
async function discoverKeyword(mediaType: ScreenType, keywordId: number, filters: Filters): Promise<TitleSummary[]> {
  const date = mediaType === "movie" ? "primary_release_date" : "first_air_date";
  const params: Record<string, string> = {
    with_keywords: String(keywordId),
    sort_by: "vote_count.desc",
    "vote_count.gte": String(MIN_VOTE_COUNT),
    include_adult: "false",
    language: "en-US",
    page: "1",
  };
  if (filters.yearFrom != null) params[`${date}.gte`] = `${filters.yearFrom}-01-01`;
  if (filters.yearTo != null) params[`${date}.lte`] = `${filters.yearTo}-12-31`;
  if (mediaType === "movie" && filters.maxRuntime != null) params["with_runtime.lte"] = String(filters.maxRuntime);
  const data = await tmdbGet<{ results: RawListItem[] }>(`/discover/${mediaType}`, params, TTL.candidates);
  return data.results.map((r) => normalizeSummary(r, mediaType));
}

/**
 * Titles sharing the most keywords with a source title, via one /discover call per
 * keyword (cached). Used to reach across media types (recs/similar never do) and to
 * top up a pool that filters have thinned out. `overlap` = how many keywords matched.
 */
export async function discoverByKeywords(
  mediaType: ScreenType,
  keywordIds: number[],
  filters: Filters,
  maxKeywords = 8,
): Promise<{ title: TitleSummary; overlap: number }[]> {
  const lists = await Promise.all(
    keywordIds.slice(0, maxKeywords).map((id) => discoverKeyword(mediaType, id, filters).catch(() => [])),
  );
  const byKey = new Map<string, { title: TitleSummary; overlap: number }>();
  for (const list of lists) {
    for (const t of list) {
      const hit = byKey.get(t.key);
      if (hit) hit.overlap++;
      else byKey.set(t.key, { title: t, overlap: 1 });
    }
  }
  return [...byKey.values()].sort((a, b) => b.overlap - a.overlap || b.title.voteCount - a.title.voteCount);
}

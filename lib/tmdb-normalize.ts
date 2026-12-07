/**
 * Pure functions that turn raw TMDB JSON into our internal types.
 * Kept free of I/O so they are easy to unit test.
 */
import type { ScreenType, Provider, Title, TitleSummary, Trailer, WatchProviders } from "./types";
import { makeTitleKey } from "./types";

/* ---------- Raw TMDB shapes (only the fields we use) ---------- */

export interface RawListItem {
  id: number;
  media_type?: string;
  title?: string;
  name?: string;
  release_date?: string;
  first_air_date?: string;
  poster_path?: string | null;
  backdrop_path?: string | null;
  overview?: string;
  vote_average?: number;
  vote_count?: number;
  popularity?: number;
}

interface RawProvider {
  provider_id: number;
  provider_name: string;
  logo_path: string | null;
  display_priority?: number;
}

export interface RawVideo {
  key: string;
  site?: string;
  type?: string;
  official?: boolean;
  iso_639_1?: string;
  name?: string;
  published_at?: string;
}

interface RawRegionProviders {
  link?: string;
  flatrate?: RawProvider[];
  free?: RawProvider[];
  ads?: RawProvider[];
  rent?: RawProvider[];
  buy?: RawProvider[];
}

export interface RawDetails extends RawListItem {
  genres?: { id: number; name: string }[];
  runtime?: number | null;
  episode_run_time?: number[];
  last_episode_to_air?: { runtime?: number | null } | null;
  number_of_seasons?: number;
  number_of_episodes?: number;
  original_language?: string;
  tagline?: string;
  created_by?: { name: string }[];
  keywords?: { keywords?: { id?: number; name: string }[]; results?: { id?: number; name: string }[] };
  credits?: {
    cast?: { name: string; order?: number }[];
    crew?: { name: string; job?: string }[];
  };
  "watch/providers"?: { results?: Record<string, RawRegionProviders> };
  videos?: { results?: RawVideo[] };
}

/* ---------- Normalizers ---------- */

function yearOf(date: string | undefined): number | null {
  if (!date) return null;
  const y = Number(date.slice(0, 4));
  return Number.isFinite(y) && y > 1800 ? y : null;
}

export function normalizeSummary(raw: RawListItem, mediaType: ScreenType): TitleSummary {
  return {
    key: makeTitleKey(mediaType, raw.id),
    id: raw.id,
    mediaType,
    title: (mediaType === "movie" ? raw.title : raw.name) ?? raw.title ?? raw.name ?? "Untitled",
    year: yearOf(mediaType === "movie" ? raw.release_date : raw.first_air_date),
    posterPath: raw.poster_path ?? null,
    overview: raw.overview ?? "",
    voteAverage: raw.vote_average ?? 0,
    voteCount: raw.vote_count ?? 0,
    popularity: raw.popularity ?? 0,
  };
}

/** /search/multi returns people too; keep only movies and TV. */
export function normalizeSearchResults(results: RawListItem[]): TitleSummary[] {
  return results
    .filter((r): r is RawListItem & { media_type: ScreenType } => r.media_type === "movie" || r.media_type === "tv")
    .map((r) => normalizeSummary(r, r.media_type));
}

/**
 * Re-rank autocomplete results. TMDB's own order is text-relevance only, so
 * "inception" puts "Bikini Inception" above far better-known titles. Blend:
 * title match (exact > prefix > contains) + how widely seen it is (log votes,
 * log popularity) + a small nudge to keep TMDB's order as a tie-breaker.
 */
export function rankSearchResults(results: TitleSummary[], query: string): TitleSummary[] {
  const q = query.trim().toLowerCase();
  const score = (t: TitleSummary, i: number) => {
    const name = t.title.toLowerCase();
    const match = name === q ? 2 : name.startsWith(q) ? 1 : name.includes(q) ? 0.4 : 0;
    return match + Math.log10(t.voteCount + 1) * 0.8 + Math.log10(t.popularity + 1) * 0.5 - i * 0.08;
  };
  return results
    .map((t, i) => ({ t, s: score(t, i) }))
    .sort((a, b) => b.s - a.s)
    .map((x) => x.t);
}

function providers(list: RawProvider[] | undefined): Provider[] {
  return (list ?? [])
    .slice()
    .sort((a, b) => (a.display_priority ?? 99) - (b.display_priority ?? 99))
    .map((p) => ({ id: p.provider_id, name: p.provider_name, logoPath: p.logo_path }));
}

export function normalizeProviders(
  raw: RawDetails["watch/providers"],
  region: string,
): WatchProviders | null {
  const r = raw?.results?.[region];
  if (!r) return null;
  return {
    region,
    link: r.link ?? null,
    flatrate: providers(r.flatrate),
    free: providers(r.free),
    ads: providers(r.ads),
    rent: providers(r.rent),
    buy: providers(r.buy),
  };
}

/**
 * Best YouTube trailer: Trailer > Teaser (clips and featurettes never), official,
 * English, "Official Trailer" in the name, not called a teaser, and not a re-release spot. Ties go to the
 * earliest upload, i.e. the original release trailer (season 1 for TV).
 */
export function pickTrailer(videos: RawVideo[] | undefined): Trailer | null {
  const scored = (videos ?? [])
    .filter((v) => v.site === "YouTube" && v.key && (v.type === "Trailer" || v.type === "Teaser"))
    .map((v) => {
      const name = v.name ?? "";
      const score =
        (v.type === "Trailer" ? 4 : 0) +
        (v.official ? 2 : 0) +
        (!v.iso_639_1 || v.iso_639_1 === "en" ? 1 : 0) +
        (/official trailer/i.test(name) ? 1 : 0) -
        (/teaser|spot/i.test(name) ? 1 : 0) -
        (/anniversary|re-?release|4k|remaster|imax/i.test(name) ? 2 : 0);
      return { v, score };
    })
    .sort((a, b) => b.score - a.score || (a.v.published_at ?? "").localeCompare(b.v.published_at ?? ""));
  const best = scored[0]?.v;
  return best ? { youtubeKey: best.key, name: best.name ?? "Trailer" } : null;
}

export function normalizeDetails(raw: RawDetails, mediaType: ScreenType, region: string): Title {
  const summary = normalizeSummary(raw, mediaType);

  const keywordList = raw.keywords?.keywords ?? raw.keywords?.results ?? [];

  const cast = (raw.credits?.cast ?? [])
    .slice()
    .sort((a, b) => (a.order ?? 999) - (b.order ?? 999))
    .slice(0, 5)
    .map((c) => c.name);

  const creators =
    mediaType === "movie"
      ? (raw.credits?.crew ?? []).filter((c) => c.job === "Director").map((c) => c.name)
      : (raw.created_by ?? []).map((c) => c.name);

  const runtime =
    mediaType === "movie"
      ? raw.runtime || null
      : raw.episode_run_time?.[0] || raw.last_episode_to_air?.runtime || null;

  return {
    ...summary,
    genres: (raw.genres ?? []).map((g) => g.name),
    keywords: keywordList.map((k) => k.name),
    keywordIds: keywordList.flatMap((k) => (typeof k.id === "number" ? [k.id] : [])),
    runtime,
    seasonCount: mediaType === "tv" ? raw.number_of_seasons ?? null : null,
    episodeCount: mediaType === "tv" ? raw.number_of_episodes ?? null : null,
    originalLanguage: raw.original_language ?? "",
    creators: Array.from(new Set(creators)),
    cast,
    tagline: raw.tagline || null,
    backdropPath: raw.backdrop_path ?? null,
    providers: normalizeProviders(raw["watch/providers"], region),
    trailer: pickTrailer(raw.videos?.results),
  };
}

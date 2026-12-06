/** TMDB image URL helpers. No secrets: image CDN URLs are public. */

const BASE = "https://image.tmdb.org/t/p";

export type PosterSize = "w92" | "w154" | "w185" | "w342" | "w500" | "w780" | "original";

export function posterUrl(path: string | null | undefined, size: PosterSize = "w342"): string | null {
  return path ? `${BASE}/${size}${path}` : null;
}

export function logoUrl(path: string | null | undefined, size: "w45" | "w92" | "w154" = "w92"): string | null {
  return path ? `${BASE}/${size}${path}` : null;
}

export function backdropUrl(path: string | null | undefined, size: "w780" | "w1280" = "w1280"): string | null {
  return path ? `${BASE}/${size}${path}` : null;
}

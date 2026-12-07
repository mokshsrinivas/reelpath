/** Round filters: media type, max movie runtime, release-year range. Pure; shared by client and server. */
import { z } from "zod";
import type { MediaType, ScreenType } from "./types";

export interface Filters {
  type: "all" | ScreenType;
  /** Minutes. Applies to movies only (TV runtimes are per episode). */
  maxRuntime: number | null;
  yearFrom: number | null;
  yearTo: number | null;
}

export const DEFAULT_FILTERS: Filters = { type: "all", maxRuntime: null, yearFrom: null, yearTo: null };

export const MIN_YEAR = 1900;
export const maxYear = () => new Date().getFullYear() + 2;

const year = z.number().int().min(MIN_YEAR).max(2100).nullable().default(null);
export const FiltersSchema = z
  .object({
    type: z.enum(["all", "movie", "tv"]).default("all"),
    maxRuntime: z.number().int().min(30).max(600).nullable().default(null),
    yearFrom: year,
    yearTo: year,
  })
  .default(DEFAULT_FILTERS);

/** Swap a reversed year range; drop empty values. */
export function cleanFilters(f: Partial<Filters>): Filters {
  const out = { ...DEFAULT_FILTERS, ...f };
  if (out.yearFrom != null && out.yearTo != null && out.yearFrom > out.yearTo) {
    [out.yearFrom, out.yearTo] = [out.yearTo, out.yearFrom];
  }
  return out;
}

/** How many filters differ from the default (for the badge). */
export function activeFilterCount(f: Filters): number {
  return (
    Number(f.type !== "all") + Number(f.maxRuntime != null) + Number(f.yearFrom != null || f.yearTo != null)
  );
}

/** Stable short signature; "" when nothing is filtered. */
export function filterSig(f: Filters): string {
  if (activeFilterCount(f) === 0) return "";
  return [f.type, f.maxRuntime ?? "", f.yearFrom ?? "", f.yearTo ?? ""].join(":");
}

/** Type + year check (works on search/list summaries). Unknown years fail a year range. */
export function passesBasic(t: { mediaType: MediaType; year: number | null }, f: Filters): boolean {
  if (f.type !== "all" && t.mediaType !== f.type) return false;
  if (f.yearFrom != null || f.yearTo != null) {
    if (t.year == null) return false;
    if (f.yearFrom != null && t.year < f.yearFrom) return false;
    if (f.yearTo != null && t.year > f.yearTo) return false;
  }
  return true;
}

/** Runtime check (needs details). Movies only; unknown runtime passes. */
export function passesRuntime(t: { mediaType: MediaType; runtime: number | null }, f: Filters): boolean {
  if (f.maxRuntime == null || t.mediaType !== "movie" || t.runtime == null) return true;
  return t.runtime <= f.maxRuntime;
}

/** Human summary for chips / empty states, e.g. "TV · 2010–2020". */
export function describeFilters(f: Filters): string {
  const parts: string[] = [];
  if (f.type !== "all") parts.push(f.type === "movie" ? "Movies" : "TV");
  if (f.maxRuntime != null) parts.push(`≤ ${f.maxRuntime} min`);
  if (f.yearFrom != null && f.yearTo != null) parts.push(f.yearFrom === f.yearTo ? `${f.yearFrom}` : `${f.yearFrom}–${f.yearTo}`);
  else if (f.yearFrom != null) parts.push(`${f.yearFrom}+`);
  else if (f.yearTo != null) parts.push(`before ${f.yearTo + 1}`);
  return parts.join(" · ");
}

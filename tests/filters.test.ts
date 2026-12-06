import { describe, expect, it } from "vitest";
import {
  DEFAULT_FILTERS,
  FiltersSchema,
  activeFilterCount,
  cleanFilters,
  describeFilters,
  filterSig,
  passesBasic,
  passesRuntime,
} from "@/lib/filters";
import { roundSig } from "@/lib/session";

describe("filters", () => {
  it("type and year range", () => {
    const f = cleanFilters({ type: "tv", yearFrom: 2000, yearTo: 2010 });
    expect(passesBasic({ mediaType: "tv", year: 2005 }, f)).toBe(true);
    expect(passesBasic({ mediaType: "movie", year: 2005 }, f)).toBe(false);
    expect(passesBasic({ mediaType: "tv", year: 2011 }, f)).toBe(false);
    expect(passesBasic({ mediaType: "tv", year: null }, f)).toBe(false);
    expect(passesBasic({ mediaType: "tv", year: null }, DEFAULT_FILTERS)).toBe(true);
  });

  it("max runtime applies to movies only; unknown runtime passes", () => {
    const f = cleanFilters({ maxRuntime: 120 });
    expect(passesRuntime({ mediaType: "movie", runtime: 136 }, f)).toBe(false);
    expect(passesRuntime({ mediaType: "movie", runtime: 101 }, f)).toBe(true);
    expect(passesRuntime({ mediaType: "movie", runtime: null }, f)).toBe(true);
    expect(passesRuntime({ mediaType: "tv", runtime: 300 }, f)).toBe(true);
  });

  it("swaps a reversed year range", () => {
    expect(cleanFilters({ yearFrom: 2020, yearTo: 1990 })).toMatchObject({ yearFrom: 1990, yearTo: 2020 });
  });

  it("counts, describes and signs active filters", () => {
    expect(activeFilterCount(DEFAULT_FILTERS)).toBe(0);
    expect(filterSig(DEFAULT_FILTERS)).toBe("");
    const f = cleanFilters({ type: "movie", maxRuntime: 90, yearFrom: 1990, yearTo: 1999 });
    expect(activeFilterCount(f)).toBe(3);
    expect(describeFilters(f)).toBe("Movies · ≤ 90 min · 1990–1999");
    expect(roundSig(["movie:1"], "", f)).not.toBe(roundSig(["movie:1"]));
    expect(roundSig(["movie:1"], "", DEFAULT_FILTERS)).toBe("movie:1");
  });

  it("schema defaults missing filters and rejects junk", () => {
    expect(FiltersSchema.parse(undefined)).toEqual(DEFAULT_FILTERS);
    expect(FiltersSchema.parse({ type: "tv" })).toEqual({ ...DEFAULT_FILTERS, type: "tv" });
    expect(() => FiltersSchema.parse({ type: "anime" })).toThrow();
    expect(() => FiltersSchema.parse({ yearFrom: 1200 })).toThrow();
  });
});

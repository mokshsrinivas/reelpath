"use client";

import { useState } from "react";
import { DEFAULT_FILTERS, MIN_YEAR, activeFilterCount, cleanFilters, describeFilters, maxYear, type Filters } from "@/lib/filters";
import { useSession } from "@/lib/store";
import { usePopover } from "./usePopover";

const RUNTIMES = [null, 90, 120, 150] as const;
const TYPES: { value: Filters["type"]; label: string }[] = [
  { value: "all", label: "Both" },
  { value: "movie", label: "Movies" },
  { value: "tv", label: "TV" },
];

/** Header button + popover: movies / TV / both, max movie runtime, year range. */
export function FilterMenu() {
  const filters = useSession((s) => s.filters);
  const { open, setOpen, ref } = usePopover();
  const count = activeFilterCount(filters);

  return (
    <div ref={ref} className="relative shrink-0">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        title={count ? describeFilters(filters) : "Filters"}
        className={`flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs transition ${
          count ? "bg-accent/15 text-foreground ring-1 ring-accent/40" : "text-muted hover:bg-surface-2 hover:text-foreground"
        }`}
      >
        <svg viewBox="0 0 16 16" className="size-3.5" fill="none" stroke="currentColor" strokeWidth={1.6}>
          <path d="M2 4h12M4.5 8h7M7 12h2" strokeLinecap="round" />
        </svg>
        <span className="hidden sm:inline">Filters</span>
        {count > 0 && <span className="rounded-full bg-accent px-1.5 text-[10px] font-semibold text-white tabular-nums">{count}</span>}
      </button>
      {open && (
        <FilterForm
          initial={filters}
          onApply={(f) => {
            useSession.getState().setFilters(f);
            setOpen(false);
          }}
        />
      )}
    </div>
  );
}

function FilterForm({ initial, onApply }: { initial: Filters; onApply: (f: Filters) => void }) {
  const [f, setF] = useState<Filters>(initial);
  const yearInput = (key: "yearFrom" | "yearTo", placeholder: string) => (
    <input
      type="number"
      inputMode="numeric"
      min={MIN_YEAR}
      max={maxYear()}
      placeholder={placeholder}
      value={f[key] ?? ""}
      onChange={(e) => {
        const n = e.target.value === "" ? null : Number(e.target.value);
        setF({ ...f, [key]: n != null && Number.isFinite(n) ? n : null });
      }}
      className="w-full rounded-lg border border-border bg-surface-2/60 px-3 py-2 text-sm tabular-nums outline-none placeholder:text-muted/60 focus:border-accent/70"
    />
  );
  const valid = [f.yearFrom, f.yearTo].every((y) => y == null || (y >= MIN_YEAR && y <= maxYear()));

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (valid) onApply(cleanFilters(f));
      }}
      className="absolute top-full right-0 z-40 mt-2 w-[min(20rem,calc(100vw-2rem))] space-y-4 rounded-2xl border border-border bg-surface/95 p-4 text-sm shadow-2xl shadow-black/60 backdrop-blur-xl"
    >
      <fieldset>
        <legend className="mb-1.5 text-xs text-muted">Show</legend>
        <div className="grid grid-cols-3 rounded-lg bg-surface-2/70 p-0.5">
          {TYPES.map((t) => (
            <button
              key={t.value}
              type="button"
              aria-pressed={f.type === t.value}
              onClick={() => setF({ ...f, type: t.value })}
              className={`rounded-md py-1.5 text-xs transition ${f.type === t.value ? "bg-accent text-white shadow" : "text-muted hover:text-foreground"}`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </fieldset>
      <fieldset>
        <legend className="mb-1.5 text-xs text-muted">Max runtime (movies)</legend>
        <div className="grid grid-cols-4 gap-1">
          {RUNTIMES.map((r) => (
            <button
              key={r ?? "any"}
              type="button"
              aria-pressed={f.maxRuntime === r}
              onClick={() => setF({ ...f, maxRuntime: r })}
              className={`rounded-md border py-1.5 text-xs transition ${
                f.maxRuntime === r ? "border-accent bg-accent/20 text-foreground" : "border-border text-muted hover:text-foreground"
              }`}
            >
              {r == null ? "Any" : `${r}m`}
            </button>
          ))}
        </div>
      </fieldset>
      <fieldset>
        <legend className="mb-1.5 text-xs text-muted">Released</legend>
        <div className="flex items-center gap-2">
          {yearInput("yearFrom", "From")}
          <span className="text-muted">–</span>
          {yearInput("yearTo", "To")}
        </div>
        {!valid && <p className="mt-1 text-[11px] text-red-300">Years must be between {MIN_YEAR} and {maxYear()}.</p>}
      </fieldset>
      {f.type !== "all" && (
        <p className="text-[11px] leading-snug text-muted">
          TMDB only links movies to movies and shows to shows, so titles of the other type are found by shared keywords
          and score on content fit alone (usually lower).
        </p>
      )}
      <div className="flex justify-between gap-2">
        <button
          type="button"
          onClick={() => setF(DEFAULT_FILTERS)}
          className="rounded-lg px-3 py-2 text-xs text-muted hover:bg-surface-2 hover:text-foreground"
        >
          Reset
        </button>
        <button
          type="submit"
          disabled={!valid}
          className="rounded-lg bg-accent px-4 py-2 text-xs font-medium text-white shadow-lg shadow-accent/25 hover:brightness-110 disabled:opacity-50"
        >
          Apply
        </button>
      </div>
    </form>
  );
}

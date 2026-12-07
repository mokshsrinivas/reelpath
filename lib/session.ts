/**
 * Pure session helpers: the path, the rounds shown along it, and what was skipped.
 * The Zustand store (lib/store.ts) is a thin wrapper around these.
 */
import { DEFAULT_FILTERS, filterSig, type Filters } from "./filters";
import type { RoundResult, TitleKey, TitleSummary } from "./types";

export interface SessionData {
  /**
   * Clicked titles, seed first. The last one is the current center. A session that starts
   * from a playlist has its songs first (see `seedCount`); together they are one starting point.
   */
  path: TitleSummary[];
  /** How many path entries are the starting seed: 1 normally, the playlist's size for a playlist. */
  seedCount?: number;
  /** rounds[i] = the network shown while path[i] was the center. */
  rounds: Record<number, RoundResult>;
}

/**
 * Identifies what a round was computed for: the path, the stated likes, the
 * filters and the "Not for me" titles. Changing any of them makes the current
 * round stale, so it is recomputed.
 */
export function roundSig(
  path: TitleKey[],
  intent = "",
  filters: Filters = DEFAULT_FILTERS,
  disliked: TitleKey[] = [],
  seedCount = 1,
): string {
  const i = normalizeIntent(intent).toLowerCase();
  const f = filterSig(filters);
  const x = [...new Set(disliked)].sort().join(",");
  const p = seedCount > 1 ? `|p=${seedCount}` : "";
  return path.join(",") + p + (i ? `|${i}` : "") + (f ? `|f=${f}` : "") + (x ? `|x=${x}` : "");
}

/** Index of the first round: the seed's (for a playlist, the round centered on the whole playlist). */
export const firstRound = (s: Pick<SessionData, "seedCount">) => Math.max(1, s.seedCount ?? 1) - 1;

/** Collapse whitespace; the same text everywhere (store, request, signature). */
export function normalizeIntent(intent: string): string {
  return intent.replace(/\s+/g, " ").trim();
}

export const emptySession = (): SessionData => ({ path: [], rounds: {}, seedCount: 1 });

export function startSession(seed: TitleSummary): SessionData {
  return { path: [seed], rounds: {}, seedCount: 1 };
}

/** Start from several songs at once: the network follows their shared vibe. */
export function startPlaylist(songs: TitleSummary[]): SessionData {
  const unique = [...new Map(songs.map((s) => [s.key, s])).values()];
  return { path: unique, rounds: {}, seedCount: unique.length };
}

export function pushTitle(s: SessionData, t: TitleSummary): SessionData {
  if (s.path.some((p) => p.key === t.key)) return s;
  return { ...s, path: [...s.path, t] };
}

/**
 * Jump back to path[index]: drop everything after it, and drop the round at
 * `index` too so it is recomputed (its exclusions may have changed).
 */
export function truncateTo(s: SessionData, index: number): SessionData {
  // The playlist is one starting point: jumping into it lands on the playlist round.
  if (index >= 0 && index < firstRound(s)) index = firstRound(s);
  if (index < 0 || index >= s.path.length) return s;
  const rounds: Record<number, RoundResult> = {};
  for (const [k, v] of Object.entries(s.rounds)) if (Number(k) < index) rounds[Number(k)] = v;
  return { ...s, path: s.path.slice(0, index + 1), rounds };
}

/**
 * How many times each title was shown and passed over. Derived from completed
 * rounds only (rounds whose center has a successor in the path), so truncating
 * the path automatically "un-skips" titles.
 */
export function skipCounts(s: SessionData): Map<TitleKey, number> {
  const counts = new Map<TitleKey, number>();
  for (let i = 0; i < s.path.length - 1; i++) {
    const round = s.rounds[i];
    if (!round) continue;
    const picked = s.path[i + 1].key;
    for (const c of round.candidates) {
      if (c.key !== picked) counts.set(c.key, (counts.get(c.key) ?? 0) + 1);
    }
  }
  return counts;
}

/** Titles skipped at least `times` times are excluded from future rounds. */
export function excludedKeys(s: SessionData, times = 2): TitleKey[] {
  return [...skipCounts(s)].filter(([, n]) => n >= times).map(([k]) => k);
}

/**
 * Negative signal for the taste profile: titles shown but not picked in the most
 * recent `maxRounds` completed rounds, tagged with the round they were skipped in.
 */
export function negativeSignals(s: SessionData, maxRounds = 4): { key: TitleKey; round: number }[] {
  const out: { key: TitleKey; round: number }[] = [];
  const lastCompleted = s.path.length - 2;
  for (let i = Math.max(0, lastCompleted - maxRounds + 1); i <= lastCompleted; i++) {
    const round = s.rounds[i];
    if (!round) continue;
    const picked = s.path[i + 1].key;
    for (const c of round.candidates) if (c.key !== picked) out.push({ key: c.key, round: i });
  }
  return out;
}

/**
 * Round confidence for the sparkline: mean score of the round's top matches
 * (wildcards excluded). The single top score is saturated by sequels (~97–98 on
 * almost any seed), so the mean of the top 8 is what tracks taste getting clearer.
 */
export function roundConfidence(round: RoundResult | undefined): number | null {
  const top = round?.candidates.filter((c) => !c.wildcard) ?? [];
  if (top.length === 0) return null;
  return Math.round(top.reduce((s, c) => s + c.score, 0) / top.length);
}

/** Confidence per round along the path, in order (rounds not yet computed are skipped). */
export function confidenceTrend(s: SessionData): { label: string; value: number }[] {
  return s.path.flatMap((p, i) => {
    const v = roundConfidence(s.rounds[i]);
    if (v == null) return [];
    return [{ label: i === firstRound(s) && (s.seedCount ?? 1) > 1 ? "Your playlist" : p.title, value: v }];
  });
}

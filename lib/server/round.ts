import "server-only";
import {
  DISCOVER_MIN_POOL,
  MAX_SCORED_CANDIDATES,
  MIN_VOTE_COUNT,
  NEGATIVE_ROUNDS,
  POOL_SOURCE_TITLES,
  SIGNAL_WINDOW,
  TOP_PER_ROUND,
  WILDCARDS_PER_ROUND,
} from "../config";
import { DEFAULT_FILTERS, passesBasic, passesRuntime, type Filters } from "../filters";
import { RERANK_POOL, applyAdjustments, type RerankResult } from "../rerank";
import { listStrength, scoreRound, selectRound, type NegativeSignal, type RelatedLists, type RoundInputs, type Scored } from "../scoring";
import { normalizeIntent, roundSig } from "../session";
import type { RoundResult, ScoredTitle, ScreenType, Title, TitleKey, TitleSummary } from "../types";
import { parseScreenKey } from "../types";
import { embedIntent, embedTitles } from "./embeddings";
import { rerank } from "./llm";
import { discoverByKeywords, getRelated, getTitles } from "./tmdb";

type Ref = { mediaType: ScreenType; id: number };
const ref = (k: TitleKey) => parseScreenKey(k) as Ref;

export interface RoundRequest {
  path: TitleKey[];
  exclude: TitleKey[];
  /** Titles shown but not picked, with the round index they were skipped in. */
  negatives: { key: TitleKey; round: number }[];
  /** What the user said they like (may be empty). */
  intent?: string;
  filters?: Filters;
  /** Titles marked "Not for me": never candidates, and the profile is steered away from them. */
  disliked?: TitleKey[];
  /** Songs only: how many leading path entries are a starting playlist (1 = a single seed). */
  seedCount?: number;
}

/** Build one round: candidates around the last title in the path, scored against the whole path. */
export async function buildRound({
  path,
  exclude,
  negatives,
  intent: rawIntent = "",
  filters = DEFAULT_FILTERS,
  disliked = [],
}: RoundRequest): Promise<RoundResult> {
  const intent = normalizeIntent(rawIntent);
  const refs = path.map(ref);

  // Recs + similar for each title in the signal window (cached; usually only the newest is a miss).
  const windowRefs = refs.slice(-SIGNAL_WINDOW);
  const [pathTitles, related] = await Promise.all([
    getTitles(refs),
    Promise.all(
      windowRefs.map(async (r) => {
        const [recommendations, similar] = await Promise.all([
          getRelated(r.mediaType, r.id, "recommendations"),
          getRelated(r.mediaType, r.id, "similar"),
        ]);
        return { recommendations, similar };
      }),
    ),
  ]);
  const window: RelatedLists[] = related.map((r) => ({
    recommendations: r.recommendations.map((t) => t.key),
    similar: r.similar.map((t) => t.key),
  }));

  // Pool: union of the last few titles' lists, minus path, repeat-skips, junk, and filtered-out titles.
  const blocked = new Set<TitleKey>([...path, ...exclude, ...disliked]);
  const eligible = (t: TitleSummary) =>
    !blocked.has(t.key) && t.voteCount >= MIN_VOTE_COUNT && !!t.posterPath && passesBasic(t, filters);
  let pool = dedupe(related.slice(-POOL_SOURCE_TITLES).flatMap((r) => [...r.recommendations, ...r.similar])).filter(eligible);

  // TMDB only links movies to movies and shows to shows, so "TV only" from a movie
  // path (or a tight year range) can leave nothing. Top up from /discover using the
  // recent picks' keywords; these get no TMDB-agreement credit, so they score on fit alone.
  const overlap = new Map<TitleKey, number>();
  if (pool.length < DISCOVER_MIN_POOL) {
    const sources = pathTitles.slice(-POOL_SOURCE_TITLES);
    const types = filters.type === "all" ? [...new Set(sources.map((t) => t.mediaType as ScreenType))] : [filters.type];
    const found = (
      await Promise.all(
        sources.flatMap((t) => types.map((type) => discoverByKeywords(type, t.keywordIds, filters).catch(() => []))),
      )
    ).flat();
    for (const f of found) overlap.set(f.title.key, (overlap.get(f.title.key) ?? 0) + f.overlap);
    pool = dedupe([...pool, ...found.map((f) => f.title).filter(eligible)]);
  }

  // Cheap pre-rank (TMDB agreement or shared keywords, then quality) so we only fetch details for promising candidates.
  const agreement = (t: TitleSummary) =>
    window.reduce((s, l) => s + listStrength(t.key, l), 0) + 0.25 * (overlap.get(t.key) ?? 0);
  const shortlist = pool
    .map((t) => ({ t, a: agreement(t), p: prior(t) }))
    .sort((x, y) => y.a - x.a || y.p - x.p)
    .slice(0, MAX_SCORED_CANDIDATES)
    .map((x) => x.t);

  const recentNegatives = negatives.filter((n) => n.round >= path.length - 1 - NEGATIVE_ROUNDS);
  const negativeKeys = [...new Set(recentNegatives.map((n) => n.key))];
  const [details, negativeTitles, dislikedTitles] = await Promise.all([
    getTitles(shortlist.map((t) => ref(t.key))),
    getTitles(negativeKeys.map(ref)).catch(() => [] as Title[]),
    getTitles(disliked.map(ref)).catch(() => [] as Title[]),
  ]);
  const candidates = details.filter((d) => passesRuntime(d, filters));
  const byKey = new Map(candidates.map((d) => [d.key, d]));

  const embeddings = await tryEmbeddings(pathTitles, candidates, negativeTitles, recentNegatives, intent, dislikedTitles);
  const { mode, scored } = scoreRound({ path: pathTitles, candidates, window, embeddings });
  const genreOf = (k: TitleKey) => byKey.get(k)?.genres[0];

  // Gemini rerank: the top of the list plus this round's likely wildcards get a
  // small (±10) adjustment and a one-line reason. Any failure keeps the plain scores.
  const pre = selectRound(scored, genreOf, TOP_PER_ROUND, WILDCARDS_PER_ROUND);
  const forLlm = dedupeBy([...scored.slice(0, RERANK_POOL), ...pre.wildcards], (s) => s.key);
  const llm = await tryRerank(
    pathTitles,
    intent,
    forLlm.map((s) => ({ title: byKey.get(s.key)!, score: s.score })),
    dislikedTitles,
  );
  const final: (Scored & { llm?: number; reason?: string })[] = llm ? applyAdjustments(scored, llm.items) : scored;

  const { top, wildcards } = selectRound(final, genreOf, TOP_PER_ROUND, WILDCARDS_PER_ROUND);
  const toTitle = (s: (typeof final)[number], wildcard: boolean): ScoredTitle => ({
    ...byKey.get(s.key)!,
    score: s.score,
    components: { ...s.components, ...(llm && llm.items.has(s.key) ? { llm: s.llm ?? 0 } : {}) },
    ...(s.reason ? { reason: s.reason } : {}),
    ...(wildcard ? { wildcard: true } : {}),
  });

  return {
    pathSig: roundSig(path, intent, filters, disliked),
    mode,
    llm: Boolean(llm),
    ...(llm?.summary ? { summary: llm.summary } : {}),
    center: pathTitles[pathTitles.length - 1],
    candidates: [...top.map((s) => toTitle(s, false)), ...wildcards.map((s) => toTitle(s, true))],
  };
}

async function tryRerank(
  path: Title[],
  intent: string,
  candidates: { title: Title; score: number }[],
  disliked: Title[],
): Promise<RerankResult | null> {
  if (candidates.length === 0) return null;
  try {
    return await rerank({ path, intent, candidates, disliked });
  } catch (err) {
    console.warn(`[round] Gemini rerank unavailable, using unadjusted scores: ${err instanceof Error ? err.message : err}`);
    return null;
  }
}

/** Embed path + candidates (+ skipped titles). Any failure falls back to keyword scoring. */
async function tryEmbeddings(
  pathTitles: Title[],
  candidates: Title[],
  negativeTitles: Title[],
  negatives: { key: TitleKey; round: number }[],
  intent: string,
  dislikedTitles: Title[],
): Promise<RoundInputs["embeddings"]> {
  try {
    const [vecs, intentVec] = await Promise.all([
      embedTitles(dedupeTitles([...pathTitles, ...candidates, ...negativeTitles, ...dislikedTitles])),
      // The stated likes are optional: if just this embedding fails, score without it.
      embedIntent(intent).catch(() => undefined),
    ]);
    const pathVecs = pathTitles.map((t) => vecs.get(t.key));
    if (pathVecs.some((v) => !v)) return undefined;
    const negs: NegativeSignal[] = negatives.flatMap((n) => {
      const vec = vecs.get(n.key);
      return vec ? [{ vec, round: n.round }] : [];
    });
    const dislikes = dislikedTitles.flatMap((t) => (vecs.get(t.key) ? [vecs.get(t.key)!] : []));
    return { path: pathVecs as Float32Array[], candidates: vecs, negatives: negs, intent: intentVec, dislikes };
  } catch (err) {
    console.warn(`[round] embeddings unavailable, using keyword scoring: ${err instanceof Error ? err.message : err}`);
    return undefined;
  }
}

function dedupe(list: TitleSummary[]): TitleSummary[] {
  const seen = new Map<TitleKey, TitleSummary>();
  for (const t of list) if (!seen.has(t.key)) seen.set(t.key, t);
  return [...seen.values()];
}

function dedupeTitles(list: Title[]): Title[] {
  return dedupeBy(list, (t) => t.key);
}

function dedupeBy<T>(list: T[], key: (t: T) => string): T[] {
  return [...new Map(list.map((t) => [key(t), t])).values()];
}

/** Rough quality prior used only for pre-ranking the pool. */
function prior(t: TitleSummary): number {
  return Math.log10(t.voteCount + 1) * (t.voteAverage / 10);
}

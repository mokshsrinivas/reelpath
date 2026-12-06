import "server-only";
import {
  MAX_SCORED_CANDIDATES,
  MIN_VOTE_COUNT,
  NEGATIVE_ROUNDS,
  POOL_SOURCE_TITLES,
  SIGNAL_WINDOW,
  TOP_PER_ROUND,
  WILDCARDS_PER_ROUND,
} from "../config";
import { listStrength, scoreRound, selectRound, type NegativeSignal, type RelatedLists, type RoundInputs } from "../scoring";
import type { MediaType, RoundResult, ScoredTitle, Title, TitleKey, TitleSummary } from "../types";
import { parseTitleKey } from "../types";
import { embedTitles } from "./embeddings";
import { getRelated, getTitles } from "./tmdb";

type Ref = { mediaType: MediaType; id: number };
const ref = (k: TitleKey) => parseTitleKey(k) as Ref;

export interface RoundRequest {
  path: TitleKey[];
  exclude: TitleKey[];
  /** Titles shown but not picked, with the round index they were skipped in. */
  negatives: { key: TitleKey; round: number }[];
}

/** Build one round: candidates around the last title in the path, scored against the whole path. */
export async function buildRound({ path, exclude, negatives }: RoundRequest): Promise<RoundResult> {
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

  // Pool: union of the last few titles' lists, minus path, repeat-skips, and junk.
  const blocked = new Set<TitleKey>([...path, ...exclude]);
  const pool = dedupe(related.slice(-POOL_SOURCE_TITLES).flatMap((r) => [...r.recommendations, ...r.similar])).filter(
    (t) => !blocked.has(t.key) && t.voteCount >= MIN_VOTE_COUNT && t.posterPath,
  );

  // Cheap pre-rank (TMDB agreement, then quality) so we only fetch details for promising candidates.
  const agreement = (t: TitleSummary) => window.reduce((s, l) => s + listStrength(t.key, l), 0);
  const shortlist = pool
    .map((t) => ({ t, a: agreement(t), p: prior(t) }))
    .sort((x, y) => y.a - x.a || y.p - x.p)
    .slice(0, MAX_SCORED_CANDIDATES)
    .map((x) => x.t);

  const recentNegatives = negatives.filter((n) => n.round >= path.length - 1 - NEGATIVE_ROUNDS);
  const negativeKeys = [...new Set(recentNegatives.map((n) => n.key))];
  const [details, negativeTitles] = await Promise.all([
    getTitles(shortlist.map((t) => ref(t.key))),
    getTitles(negativeKeys.map(ref)).catch(() => [] as Title[]),
  ]);
  const byKey = new Map(details.map((d) => [d.key, d]));

  const embeddings = await tryEmbeddings(pathTitles, details, negativeTitles, recentNegatives);
  const { mode, scored } = scoreRound({ path: pathTitles, candidates: details, window, embeddings });

  const { top, wildcards } = selectRound(scored, (k) => byKey.get(k)?.genres[0], TOP_PER_ROUND, WILDCARDS_PER_ROUND);
  const toTitle = (s: (typeof scored)[number], wildcard: boolean): ScoredTitle => ({
    ...byKey.get(s.key)!,
    score: s.score,
    components: s.components,
    ...(wildcard ? { wildcard: true } : {}),
  });

  return {
    pathSig: path.join(","),
    mode,
    center: pathTitles[pathTitles.length - 1],
    candidates: [...top.map((s) => toTitle(s, false)), ...wildcards.map((s) => toTitle(s, true))],
  };
}

/** Embed path + candidates (+ skipped titles). Any failure falls back to keyword scoring. */
async function tryEmbeddings(
  pathTitles: Title[],
  candidates: Title[],
  negativeTitles: Title[],
  negatives: { key: TitleKey; round: number }[],
): Promise<RoundInputs["embeddings"]> {
  try {
    const vecs = await embedTitles(dedupeTitles([...pathTitles, ...candidates, ...negativeTitles]));
    const pathVecs = pathTitles.map((t) => vecs.get(t.key));
    if (pathVecs.some((v) => !v)) return undefined;
    const negs: NegativeSignal[] = negatives.flatMap((n) => {
      const vec = vecs.get(n.key);
      return vec ? [{ vec, round: n.round }] : [];
    });
    return { path: pathVecs as Float32Array[], candidates: vecs, negatives: negs };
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
  return [...new Map(list.map((t) => [t.key, t])).values()];
}

/** Rough quality prior used only for pre-ranking the pool. */
function prior(t: TitleSummary): number {
  return Math.log10(t.voteCount + 1) * (t.voteAverage / 10);
}

import "server-only";
import {
  MAX_SCORED_CANDIDATES,
  MIN_VOTE_COUNT,
  NODES_PER_ROUND,
  POOL_SOURCE_TITLES,
  SIGNAL_WINDOW,
} from "../config";
import { listStrength, scoreCandidates, type RelatedLists } from "../scoring";
import type { MediaType, RoundResult, ScoredTitle, TitleKey, TitleSummary } from "../types";
import { parseTitleKey } from "../types";
import { getRelated, getTitles } from "./tmdb";

type Ref = { mediaType: MediaType; id: number };

export interface RoundRequest {
  path: TitleKey[];
  exclude: TitleKey[];
}

/** Build one round: candidates around the last title in the path, scored against the whole path. */
export async function buildRound({ path, exclude }: RoundRequest): Promise<RoundResult> {
  const refs = path.map((k) => parseTitleKey(k) as Ref);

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

  const details = await getTitles(shortlist.map((t) => ({ mediaType: t.mediaType, id: t.id })));
  const byKey = new Map(details.map((d) => [d.key, d]));

  const scored = scoreCandidates(pathTitles, details, window);
  const candidates: ScoredTitle[] = scored.slice(0, NODES_PER_ROUND).map((s) => ({
    ...byKey.get(s.key)!,
    score: s.score,
    components: s.components,
  }));

  return { pathSig: path.join(","), center: pathTitles[pathTitles.length - 1], candidates };
}

function dedupe(list: TitleSummary[]): TitleSummary[] {
  const seen = new Map<TitleKey, TitleSummary>();
  for (const t of list) if (!seen.has(t.key)) seen.set(t.key, t);
  return [...seen.values()];
}

/** Rough quality prior used only for pre-ranking the pool. */
function prior(t: TitleSummary): number {
  return Math.log10(t.voteCount + 1) * (t.voteAverage / 10);
}

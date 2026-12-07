import "server-only";
import { NEGATIVE_ROUNDS, POOL_SOURCE_TITLES, SONGS, TOP_PER_ROUND, WILDCARDS_PER_ROUND } from "../config";
import { RERANK_POOL, applyAdjustments, type RerankResult } from "../rerank";
import { listStrength, recencyMean, scoreRound, selectRound, type NegativeSignal, type RelatedLists, type RoundInputs, type Scored } from "../scoring";
import { normalizeIntent, roundSig } from "../session";
import { featureScore, featureSimilarity, normalizeTrack, popularityPrior, songFingerprint, songIdentity, songKey, type RawDeezerTrack } from "../songs";
import type { RoundResult, ScoredTitle, Title, TitleKey } from "../types";
import { artistRadio, artistTop, relatedArtists } from "./deezer";
import { embedIntent, embedSongs, embedTexts } from "./embeddings";
import { rerank } from "./llm";
import { analyzeTracks, cachedAnalysis, getSongs } from "./songs";
import type { RoundRequest } from "./round";

/**
 * cosine → [0,1] for song fingerprints. PROVISIONAL: song fingerprints share a fixed
 * template ("Music: … Instruments: … Moods: …"), so their cosines sit higher than
 * films'. Not yet measured (the free-tier embedding quota ran out while building
 * this); similarity is blended 50/50 with the calibrated listening-notes match
 * meanwhile. See README.
 */
export const SONG_COSINE_RANGE = { floor: 0.8, ceil: 0.95 } as const;

const idOf = (k: TitleKey) => Number(k.slice("song:".length));

/**
 * One songs round. Same shape as the movie round, different sources:
 *   pool       = Deezer artist radio + related artists' top tracks + the artist's own top tracks,
 *                for the last few songs in the path
 *   similarity = cosine of Gemini's listening notes (embedded) to the taste profile
 *   agreement  = how high the song sits in those Deezer lists (the "tmdb" slot)
 *   quality    = Deezer popularity (log rank)
 * then the same Gemini rerank (±10 with reasons), at most 2 songs per artist.
 */
export async function buildSongRound({
  path,
  exclude,
  negatives,
  intent: rawIntent = "",
  disliked = [],
}: RoundRequest): Promise<RoundResult> {
  const intent = normalizeIntent(rawIntent);
  const windowKeys = path.slice(-POOL_SOURCE_TITLES);

  const [pathTitles, dislikedTitles] = await Promise.all([
    getSongs(path.map(idOf)),
    getSongs(disliked.map(idOf)).catch(() => [] as Title[]),
  ]);
  if (pathTitles.length !== path.length) throw new Error("Couldn't load every song in the path from Deezer.");
  const byPathKey = new Map(pathTitles.map((t) => [t.key, t]));

  // Similar-song lists for each recent pick (cached per artist, so repeats are free).
  const lists = await Promise.all(windowKeys.map((k) => songLists(byPathKey.get(k)!)));
  const window: RelatedLists[] = lists.map((l) => ({
    recommendations: l.radio.map((t) => songKey(t.id)),
    similar: l.related.map((t) => songKey(t.id)),
  }));

  // Pool: everything in those lists, minus the path (any version of it), repeat skips and "not for me".
  const blocked = new Set<TitleKey>([...path, ...exclude, ...disliked]);
  const pathIds = new Set(pathTitles.map(songIdentity));
  const seen = new Set<string>();
  const pool: RawDeezerTrack[] = [];
  for (const t of lists.flatMap((l) => [...l.radio, ...l.related])) {
    const ident = songIdentity({ title: t.title_short || t.title, subtitle: t.artist.name });
    if (blocked.has(songKey(t.id)) || pathIds.has(ident) || seen.has(ident) || t.readable === false || !t.preview) continue;
    seen.add(ident);
    pool.push(t);
  }

  // Cheap pre-rank (list agreement, then popularity), max 3 per artist, then listen to the shortlist.
  const agreement = (t: RawDeezerTrack) => window.reduce((s, l) => s + listStrength(songKey(t.id), l), 0);
  const perArtist = new Map<number, number>();
  const shortlist = pool
    .map((t) => ({ t, a: agreement(t), p: popularityPrior(t.rank ?? 0) }))
    .sort((x, y) => y.a - x.a || y.p - x.p)
    .filter(({ t }) => {
      const n = perArtist.get(t.artist.id) ?? 0;
      perArtist.set(t.artist.id, n + 1);
      return n < SONGS.maxPerArtist + 1;
    })
    .slice(0, SONGS.maxScored)
    .map((x) => x.t);

  const analyses = await analyzeTracks(shortlist);
  const heard = shortlist.filter((t) => analyses.get(t.id));
  // If Gemini couldn't listen at all, still show something (scored on Deezer's lists alone).
  const candidates = (heard.length > 0 ? heard : shortlist).map((t) => normalizeTrack(t, [], analyses.get(t.id) ?? null));
  const byKey = new Map(candidates.map((c) => [c.key, c]));

  const recentNegatives = negatives.filter((n) => n.round >= path.length - 1 - NEGATIVE_ROUNDS);
  const embeddings = await tryEmbeddings(pathTitles, candidates, recentNegatives, intent, dislikedTitles);
  const quality = new Map(candidates.map((c) => [c.key, popularityPrior(c.song?.rank ?? 0)]));
  // Without embeddings (quota, outage), compare Gemini's listening notes directly.
  const pathNotes = pathTitles.map((t) => t.song?.analysis ?? null);
  const fallbackSimilarity = (c: { key: TitleKey }) => {
    const a = byKey.get(c.key)?.song?.analysis;
    if (!a || pathNotes.some((p) => !p)) return 0;
    return recencyMean(pathNotes.map((p) => featureScore(featureSimilarity(p!, a))));
  };
  const { mode, scored: rawScored } = scoreRound({
    path: pathTitles,
    candidates,
    window,
    embeddings,
    quality,
    cosineRange: SONG_COSINE_RANGE,
    fallbackSimilarity,
    // Half embeddings (captures what the music evokes, and your stated likes), half the
    // listening-notes match (tempo, energy, moods…). Also hedges the embedding range.
    similarityBlend: { weight: 0.5, fn: fallbackSimilarity },
  });
  const scored = capPerArtist(rawScored, (k) => byKey.get(k)?.song?.artistId);
  const genreOf = (k: TitleKey) => byKey.get(k)?.genres[0];

  const pre = selectRound(scored, genreOf, TOP_PER_ROUND, WILDCARDS_PER_ROUND);
  const forLlm = [...new Map([...scored.slice(0, RERANK_POOL), ...pre.wildcards].map((s) => [s.key, s])).values()];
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
    pathSig: roundSig(path, intent, undefined, disliked),
    mode,
    llm: Boolean(llm),
    ...(llm?.summary ? { summary: llm.summary } : {}),
    center: pathTitles[pathTitles.length - 1],
    candidates: [...top.map((s) => toTitle(s, false)), ...wildcards.map((s) => toTitle(s, true))],
  };
}

/** Deezer's neighbours of one song: its artist's radio (best first), then related artists' and the artist's own top tracks. */
async function songLists(song: Title): Promise<{ radio: RawDeezerTrack[]; related: RawDeezerTrack[] }> {
  const artistId = song.song!.artistId;
  const [radio, related, own] = await Promise.all([
    artistRadio(artistId).catch(() => []),
    relatedArtists(artistId).catch(() => []),
    artistTop(artistId, SONGS.sameArtistTracks).catch(() => []),
  ]);
  const relatedTops = await Promise.all(related.map((a) => artistTop(a.id, SONGS.relatedArtistTracks).catch(() => [])));
  // Interleave by rank so every related artist's best track comes before anyone's second.
  const interleaved: RawDeezerTrack[] = [];
  for (let i = 0; i < SONGS.relatedArtistTracks; i++) for (const list of relatedTops) if (list[i]) interleaved.push(list[i]);
  return { radio, related: [...interleaved, ...own] };
}

/** Keep at most SONGS.maxPerArtist songs per artist (the best-scored ones). */
function capPerArtist<T extends { key: TitleKey }>(scored: T[], artistOf: (k: TitleKey) => number | undefined): T[] {
  const n = new Map<number, number>();
  return scored.filter((s) => {
    const a = artistOf(s.key);
    if (a == null) return true;
    const c = n.get(a) ?? 0;
    n.set(a, c + 1);
    return c < SONGS.maxPerArtist;
  });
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
    console.warn(`[song-round] Gemini rerank unavailable: ${err instanceof Error ? err.message : err}`);
    return null;
  }
}

/** Embed the path, candidates and skips by sound. Any failure (or an unheard path song) → keyword mode. */
async function tryEmbeddings(
  pathTitles: Title[],
  candidates: Title[],
  negatives: { key: TitleKey; round: number }[],
  intent: string,
  dislikedTitles: Title[],
): Promise<RoundInputs["embeddings"]> {
  try {
    if (pathTitles.some((t) => !t.song?.analysis)) return undefined;
    // Skipped songs were candidates before, so their notes are cached; unheard ones are just left out.
    const negNotes = negatives.flatMap((n) => {
      const a = cachedAnalysis(idOf(n.key));
      return a ? [{ ...n, text: songFingerprint(a) }] : [];
    });
    const [vecs, negVecs, intentVec] = await Promise.all([
      embedSongs([...pathTitles, ...candidates, ...dislikedTitles]),
      embedTexts(negNotes.map((n) => n.text)),
      embedIntent(intent, "song").catch(() => undefined),
    ]);
    const negs: NegativeSignal[] = negNotes.map((n, i) => ({ vec: negVecs[i], round: n.round }));
    const dislikes = dislikedTitles.flatMap((t) => (vecs.get(t.key) ? [vecs.get(t.key)!] : []));
    return { path: pathTitles.map((t) => vecs.get(t.key)!), candidates: vecs, negatives: negs, intent: intentVec, dislikes };
  } catch (err) {
    console.warn(`[song-round] embeddings unavailable: ${err instanceof Error ? err.message : err}`);
    return undefined;
  }
}

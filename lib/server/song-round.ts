import "server-only";
import { NEGATIVE_ROUNDS, POOL_SOURCE_TITLES, SONGS, TOP_PER_ROUND, WILDCARDS_PER_ROUND } from "../config";
import { RERANK_POOL, applyAdjustments, type RerankResult } from "../rerank";
import { listStrength, recencyMean, scoreRound, selectRound, type NegativeSignal, type RelatedLists, type RoundInputs, type Scored } from "../scoring";
import { normalizeIntent, roundSig } from "../session";
import {
  capPerArtist,
  featureScore,
  featureSimilarity,
  interleave,
  normalizeTrack,
  playlistCenter,
  popularityPrior,
  songFingerprint,
  songIdentity,
  songKey,
  type RawDeezerTrack,
} from "../songs";
import type { RoundResult, ScoredTitle, SongAnalysis, Title, TitleKey } from "../types";
import { normalize, weightedSum } from "../vectors";
import { artistRadio, artistTop, relatedArtists, searchTracks } from "./deezer";
import { embedIntent, embedSongs, embedTexts } from "./embeddings";
import { rerank } from "./llm";
import type { RoundRequest } from "./round";
import { analyzeTracks, cachedAnalysis, getSongs } from "./songs";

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
 * One step of the taste path. Normally one song; a starting playlist is one step made of
 * several songs (their shared vibe: equal weight, all feeding the pool).
 */
type Step = Title[];

/**
 * One songs round. Same shape as the movie round, different sources:
 *   pool       = Deezer artist radio + related artists' top tracks + the artist's own top tracks,
 *                for the last few steps of the path (a playlist step uses all its songs)
 *   similarity = cosine of Gemini's listening notes (embedded) to the taste profile,
 *                blended with a direct listening-notes match
 *   agreement  = how high the song sits in those Deezer lists (the "tmdb" slot)
 *   quality    = Deezer popularity (log rank)
 * then the same Gemini rerank (±10 with reasons), at most 2 songs per artist, and never
 * fewer than SONGS.minRecs songs (the pool is widened, then limits relaxed, until there are).
 */
export async function buildSongRound({
  path,
  exclude,
  negatives,
  intent: rawIntent = "",
  disliked = [],
  seedCount: rawSeedCount = 1,
}: RoundRequest): Promise<RoundResult> {
  const intent = normalizeIntent(rawIntent);
  const seedCount = Math.max(1, Math.min(rawSeedCount, path.length));

  const [pathTitles, dislikedTitles] = await Promise.all([
    getSongs(path.map(idOf)),
    getSongs(disliked.map(idOf)).catch(() => [] as Title[]),
  ]);
  if (pathTitles.length !== path.length) throw new Error("Couldn't load every song in the path from Deezer.");

  const steps: Step[] = [pathTitles.slice(0, seedCount), ...pathTitles.slice(seedCount).map((t) => [t])];
  const windowSteps = steps.slice(-POOL_SOURCE_TITLES);

  // Similar-song lists for each recent step (cached per artist, so repeats are free).
  const lists = await Promise.all(windowSteps.map(stepLists));
  const window: RelatedLists[] = lists.map((l) => ({
    recommendations: l.radio.map((t) => songKey(t.id)),
    similar: l.related.map((t) => songKey(t.id)),
  }));

  const blocked = new Set<TitleKey>([...path, ...exclude, ...disliked]);
  const pathIds = new Set(pathTitles.map(songIdentity));
  const eligible = (t: RawDeezerTrack) =>
    !blocked.has(songKey(t.id)) &&
    !pathIds.has(songIdentity({ title: t.title_short || t.title, subtitle: t.artist.name })) &&
    t.readable !== false &&
    !!t.preview;
  const agreement = (t: RawDeezerTrack) => window.reduce((s, l) => s + listStrength(songKey(t.id), l), 0);

  // Steps from strict to relaxed; stop as soon as the round has enough songs.
  //   0: the normal pool, max 2 per artist
  //   1: + radios of related artists and genre searches, max 3 per artist
  //   2: + songs Gemini couldn't listen to, no per-artist limit
  let pool = dedupeTracks(lists.flatMap((l) => [...l.radio, ...l.related]).filter(eligible));
  let scoredRound: Awaited<ReturnType<typeof scoreCandidates>> | null = null;
  for (let level = 0; level <= 2; level++) {
    if (level === 1) pool = dedupeTracks([...pool, ...(await widerPool(windowSteps)).filter(eligible)]);
    const perArtist = level === 0 ? SONGS.maxPerArtist : level === 1 ? SONGS.maxPerArtist + 1 : Infinity;
    const shortlist = capPerArtist(
      pool
        .map((t) => ({ t, a: agreement(t), p: popularityPrior(t.rank ?? 0) }))
        .sort((x, y) => y.a - x.a || y.p - x.p)
        .map((x) => x.t),
      (t) => t.artist.id,
      perArtist + 1,
    ).slice(0, SONGS.maxScored + level * 8);

    const analyses = await analyzeTracks(shortlist);
    const heard = shortlist.filter((t) => analyses.get(t.id));
    const useUnheard = level === 2 || heard.length === 0;
    const candidates = (useUnheard ? shortlist : heard).map((t) => normalizeTrack(t, [], analyses.get(t.id) ?? null));
    scoredRound = await scoreCandidates({ steps, candidates, window, negatives, path, intent, dislikedTitles, perArtist });
    if (scoredRound.scored.length >= SONGS.minRecs) break;
  }
  const { mode, scored, byKey } = scoredRound!;
  const genreOf = (k: TitleKey) => byKey.get(k)?.genres[0];

  const pre = selectRound(scored, genreOf, TOP_PER_ROUND, WILDCARDS_PER_ROUND);
  const forLlm = [...new Map([...scored.slice(0, RERANK_POOL), ...pre.wildcards].map((s) => [s.key, s])).values()];
  const llm = await tryRerank(
    pathTitles,
    intent,
    forLlm.map((s) => ({ title: byKey.get(s.key)!, score: s.score })),
    dislikedTitles,
    seedCount,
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

  const onPlaylist = steps.length === 1 && seedCount > 1;
  return {
    pathSig: roundSig(path, intent, undefined, disliked, seedCount),
    mode,
    llm: Boolean(llm),
    ...(llm?.summary ? { summary: llm.summary } : {}),
    center: onPlaylist ? playlistCenter(steps[0]) : pathTitles[pathTitles.length - 1],
    ...(onPlaylist ? { playlist: steps[0] } : {}),
    candidates: [...top.map((s) => toTitle(s, false)), ...wildcards.map((s) => toTitle(s, true))],
  };
}

/** Score candidates against the steps of the path; returns them best first, capped per artist. */
async function scoreCandidates({
  steps,
  candidates,
  window,
  negatives,
  path,
  intent,
  dislikedTitles,
  perArtist,
}: {
  steps: Step[];
  candidates: Title[];
  window: RelatedLists[];
  negatives: RoundRequest["negatives"];
  path: TitleKey[];
  intent: string;
  dislikedTitles: Title[];
  perArtist: number;
}) {
  const byKey = new Map(candidates.map((c) => [c.key, c]));
  const offset = steps[0].length - 1; // path index → step index
  const recentNegatives = negatives
    .filter((n) => n.round >= path.length - 1 - NEGATIVE_ROUNDS)
    .map((n) => ({ key: n.key, round: n.round - offset }))
    .filter((n) => n.round >= 0);
  const embeddings = await tryEmbeddings(steps, candidates, recentNegatives, intent, dislikedTitles);
  const quality = new Map(candidates.map((c) => [c.key, popularityPrior(c.song?.rank ?? 0)]));

  // Listening-notes match: per step, the mean match to its songs Gemini heard; then recency-weighted over steps.
  const stepNotes = steps.map((s) => s.map((t) => t.song?.analysis).filter((a): a is SongAnalysis => !!a));
  const fallbackSimilarity = (c: { key: TitleKey }) => {
    const a = byKey.get(c.key)?.song?.analysis;
    if (!a || stepNotes.some((n) => n.length === 0)) return 0;
    return recencyMean(stepNotes.map((n) => n.reduce((s, p) => s + featureScore(featureSimilarity(p, a)), 0) / n.length));
  };
  const { mode, scored } = scoreRound({
    path: steps.map((s) => s[s.length - 1]),
    candidates,
    window,
    embeddings,
    quality,
    cosineRange: SONG_COSINE_RANGE,
    fallbackSimilarity,
    // Half embeddings (what the music evokes, and your stated likes), half the
    // listening-notes match (tempo, energy, moods…). Also hedges the embedding range.
    similarityBlend: { weight: 0.5, fn: fallbackSimilarity },
  });
  return { mode, byKey, scored: capPerArtist(scored, (s) => byKey.get(s.key)?.song?.artistId, perArtist) };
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
  // Every related artist's best track comes before anyone's second.
  return { radio, related: [...interleave(relatedTops), ...own] };
}

/** A step's lists: one song's, or a playlist's merged round-robin so every song contributes equally. */
async function stepLists(step: Step): Promise<{ radio: RawDeezerTrack[]; related: RawDeezerTrack[] }> {
  const each = await Promise.all(step.slice(0, SONGS.playlistSources).map(songLists));
  if (each.length === 1) return each[0];
  return {
    radio: dedupeTracks(interleave(each.map((l) => l.radio))),
    related: dedupeTracks(interleave(each.map((l) => l.related))),
  };
}

/** More neighbours when a round comes up short: related artists' radios and searches for the songs' genres. */
async function widerPool(steps: Step[]): Promise<RawDeezerTrack[]> {
  const songs = steps.flat().slice(-SONGS.playlistSources);
  const related = (await Promise.all(songs.map((s) => relatedArtists(s.song!.artistId).catch(() => [])))).flatMap((r) =>
    r.slice(0, 3),
  );
  const genres = [...new Set(songs.flatMap((s) => s.song?.analysis?.genres.slice(0, 1) ?? []))].slice(0, 3);
  const found = await Promise.all([
    ...related.map((a) => artistRadio(a.id).catch(() => [])),
    ...genres.map((g) => searchTracks(g).catch(() => [])),
  ]);
  return interleave(found);
}

function dedupeTracks(list: RawDeezerTrack[]): RawDeezerTrack[] {
  const seen = new Set<string>();
  return list.filter((t) => {
    const id = songIdentity({ title: t.title_short || t.title, subtitle: t.artist.name });
    if (seen.has(id)) return false;
    seen.add(id);
    return true;
  });
}

async function tryRerank(
  path: Title[],
  intent: string,
  candidates: { title: Title; score: number }[],
  disliked: Title[],
  seedCount: number,
): Promise<RerankResult | null> {
  if (candidates.length === 0) return null;
  try {
    return await rerank({ path, intent, candidates, disliked, seedCount });
  } catch (err) {
    console.warn(`[song-round] Gemini rerank unavailable: ${err instanceof Error ? err.message : err}`);
    return null;
  }
}

/**
 * Embed the steps, candidates and skips by sound. A playlist step is the normalized mean of
 * its songs' vectors. Any failure (or a step with no song Gemini heard) → listening-notes mode.
 */
async function tryEmbeddings(
  steps: Step[],
  candidates: Title[],
  negatives: { key: TitleKey; round: number }[],
  intent: string,
  dislikedTitles: Title[],
): Promise<RoundInputs["embeddings"]> {
  try {
    if (steps.some((s) => !s.some((t) => t.song?.analysis))) return undefined;
    // Skipped songs were candidates before, so their notes are cached; unheard ones are just left out.
    const negAnalyses = await Promise.all(negatives.map((n) => cachedAnalysis(idOf(n.key))));
    const negNotes = negatives.flatMap((n, i) => {
      const a = negAnalyses[i];
      return a ? [{ ...n, text: songFingerprint(a) }] : [];
    });
    const [vecs, negVecs, intentVec] = await Promise.all([
      embedSongs([...steps.flat(), ...candidates, ...dislikedTitles]),
      embedTexts(negNotes.map((n) => n.text)),
      embedIntent(intent, "song").catch(() => undefined),
    ]);
    const stepVecs = steps.map((s) => {
      const members = s.flatMap((t) => (vecs.get(t.key) ? [vecs.get(t.key)!] : []));
      return normalize(weightedSum(members.map((vec) => ({ vec, weight: 1 })), members[0].length));
    });
    const negs: NegativeSignal[] = negNotes.map((n, i) => ({ vec: negVecs[i], round: n.round }));
    const dislikes = dislikedTitles.flatMap((t) => (vecs.get(t.key) ? [vecs.get(t.key)!] : []));
    return { path: stepVecs, candidates: vecs, negatives: negs, intent: intentVec, dislikes };
  } catch (err) {
    console.warn(`[song-round] embeddings unavailable: ${err instanceof Error ? err.message : err}`);
    return undefined;
  }
}

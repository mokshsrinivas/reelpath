# Reelpath

Enter a movie or TV show and explore an interactive network of recommendations. Every title you click
sharpens a taste profile built from your **whole path**, so recommendations (and their confidence scores)
get more specific the deeper you go. Stop when you find something, and get a "Watch this" card with where
it's streaming.

> Status: **Phase 3**: embedding-based taste profile, negative signal, wildcards, score sparkline.

## Setup

Requires Node ≥ 20.9 (Node 22+ recommended).

```bash
npm install
cp .env.example .env.local   # then fill in the keys
npm run dev                  # http://localhost:3000
```

### Environment variables (server-side only)

| Variable         | Where to get it                                   | Needed from |
| ---------------- | ------------------------------------------------- | ----------- |
| `TMDB_API_KEY`   | themoviedb.org → Settings → API (v3 key **or** v4 read token) | Phase 1 |
| `GEMINI_API_KEY` | aistudio.google.com/apikey                        | Phase 3     |

Keys are only read in `lib/server/*` (guarded by `server-only`). The browser talks only to `/api/*`.

## Scripts

- `npm run dev`: dev server
- `npm test`: Vitest unit tests
- `npm run typecheck` / `npm run lint`

## Architecture

```
app/
  api/search/route.ts        GET /api/search?q=…      → movie + TV autocomplete
  api/title/[key]/route.ts   GET /api/title/movie:603 → full normalized Title
  api/round/route.ts         POST /api/round {path, exclude} → center + 10 scored candidates
components/                  client UI (SearchBox, NetworkGraph, SidePanel, Breadcrumb, …)
lib/
  types.ts                   Title / TitleSummary, composite keys "movie:603" | "tv:1396"
  scoring.ts                 pure scoring (unit tested)
  session.ts                 pure path/round/skip logic (unit tested)
  store.ts                   Zustand store (sessionStorage-persisted)
  config.ts                  tunables (MIN_VOTE_COUNT, region, TTLs, concurrency)
  tmdb-normalize.ts          pure TMDB JSON → internal types (unit tested)
  server/tmdb.ts             TMDB client: SQLite cache, request de-duping, concurrency limit, 429 retry
  server/round.ts            candidate pool + scoring orchestration
  server/embeddings.ts       Gemini embeddings, batched + cached (falls back to keyword scoring)
  fingerprint.ts / vectors.ts  title text for embedding; vector math
  server/cache.ts            better-sqlite3 key/value cache at .cache/reelpath.sqlite (/tmp on Vercel)
tests/                       Vitest
```

Title details are fetched in one call using `append_to_response=keywords,credits,watch/providers`, then
cached for a week, so the same title is never fetched twice.

## Deploying (Vercel)

GitHub Pages can't run this app because it needs server routes to keep the API keys private, so it's
deployed on Vercel instead:

1. On [vercel.com/new](https://vercel.com/new), import this GitHub repo (framework auto-detects as Next.js).
2. Under **Environment Variables**, add `TMDB_API_KEY` (and `GEMINI_API_KEY` from Phase 3).
3. Deploy. Every push to `main` redeploys automatically.

On Vercel the SQLite cache lives in `/tmp`, so it's per-instance and resets on cold starts.

## How the scoring works

**Path.** The titles you click, seed first. The latest pick weighs 1 and each earlier pick 0.75× the one
after it, so the seed still matters but less over time.

**Title embedding.** Each title becomes a text fingerprint,
`{title} ({year}, {Movie|TV series}). Genres: … Keywords: … Director/Creator: … Cast: … Overview: …`,
embedded with Gemini `gemini-embedding-2` at 768 dimensions. Vectors are cached in SQLite, keyed by model, size
and a hash of the text, so a title is never embedded twice.

**Taste profile.**
`profile = normalize( Σ wᵢ·vᵢ − Σ negatives )`. A title that was shown but not picked pulls the profile away
by 0.15 × the weight of the pick made in that round (recency-decayed like everything else). A round's total
pull is capped at 0.3 × the pick's weight: with 9 skips a round, uncapped skips would outweigh the pick, and
since skipped titles share the pick's neighbourhood they'd push the profile right out of it. Only the last 4
completed rounds contribute.

**Candidate pool.** Union of TMDB `/recommendations` + `/similar` for the last 3 path titles, minus titles
already in the path, titles passed over twice, titles with fewer than 50 votes (`MIN_VOTE_COUNT`), and titles
with no poster. The pool is pre-ranked cheaply and the top 40 are fetched, embedded and scored.

**Confidence score (0–100).**

| Term         | Definition |
| ------------ | ---------- |
| `similarity` | `cosine(profile, candidate)` mapped linearly from 0.55 → 0 to 0.90 → 1 (fixed range; see below) |
| `tmdb`       | recency-weighted mean over the last 8 picks of how strongly each pick's TMDB lists include the candidate: 1.0 at the top of `/recommendations`, fading to 0.5 at the bottom; `/similar` hits count 0.6× |
| `quality`    | vote average mapped 5 → 0 … 8.5 → 1, times confidence `log10(votes+1)/4` (full at 10k votes) |
| `raw`        | `0.65·similarity + 0.20·tmdb + 0.15·quality` |
| `score`      | fixed logistic `100 / (1 + e^(−10·(raw − 0.5)))`, rounded |

- **Calibration is fixed, never fitted per round**, so the same raw value always means the same score. The cosine
  range and logistic midpoint are provisional until tuned against real Gemini rounds.
- **No depth bonus.** Every term is a normalized weighted mean or a fixed mapping; repeating the same pick five
  times gives exactly the same scores as picking it once (there's a unit test for that). Scores rise only when
  the profile gets more specific: consistent picks pull the profile toward one region, so on-theme candidates sit
  closer to it. A path that pulls two ways scores lower, honestly.
- **Fallback.** If Gemini is unavailable (no key, quota, outage), `similarity` falls back to genre + √keyword
  Jaccard overlap with the path, the negative signal is skipped, and the UI shows "Keyword mode".

**Each round** shows the top 8 by score plus 2 **wildcards** (dashed teal ring): from the remaining candidates,
titles with decent quality (≥ 0.45) that aren't unrelated (similarity ≥ 0.2), preferring a primary genre the
top 8 don't already cover. Wildcards show their real score, which is usually lower: that's the point.

**Sparkline.** The header plots the top (non-wildcard) score per round on a fixed 0–100 axis, so a rising line
means confidence actually rose.

## Attribution

This product uses the TMDB API but is not endorsed or certified by TMDB.
Streaming availability data is provided by JustWatch via TMDB.

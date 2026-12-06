# Reelpath

Enter a movie or TV show and explore an interactive network of recommendations. Every title you click
sharpens a taste profile built from your **whole path**, so recommendations (and their confidence scores)
get more specific the deeper you go. Stop when you find something, and get a "Watch this" card with where
it's streaming.

> Status: **Phase 2**: network MVP (seed → candidates → force graph → recenter → breadcrumb).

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

**Path.** The titles you click, seed first. Each round is computed from the *whole* path, recency-weighted:
the latest pick weighs 1, each earlier pick 0.75× the one after it.

**Candidate pool.** Union of TMDB `/recommendations` + `/similar` for the last 3 path titles, minus titles
already in the path, titles you've passed over twice, titles with fewer than 50 votes, and titles with no
poster. The pool is cheaply pre-ranked and the top 40 get full details fetched and scored; the top 10 are shown.

**Score (Phase 2).** Content features and TMDB agreement only (embeddings arrive in Phase 3):

| Term      | Definition |
| --------- | ---------- |
| `content` | recency-weighted mean over path titles of `0.35·J(genres) + 0.65·√J(keywords)` (J = Jaccard) |
| `tmdb`    | recency-weighted mean over the last 8 path titles of how strongly each one's TMDB lists include the candidate: 1.0 at the top of `/recommendations`, fading to 0.5 at the bottom; `/similar` hits count 0.6× |
| `raw`     | `0.7·content + 0.3·tmdb` ∈ [0, 1] |
| `score`   | `100 / (1 + e^(−10·(raw − 0.42)))`, rounded |

Notes on the choices:
- **√ on keyword Jaccard.** TMDB keyword sets are large and specific, so raw Jaccard rarely tops ~0.15 even for
  sequels, and 2–3 genre labels would otherwise dominate.
- **Rank-aware TMDB signal.** A plain "fraction of path titles that list it" is 1.0 for *every* candidate at
  depth 1 (they all came from the seed), which carries no information.
- **Fixed logistic calibration.** The constants were tuned once on real rounds and are never fitted per round,
  so the same raw value always means the same score.
- **No depth bonus.** Every term is a normalized weighted mean, so a longer path can't raise scores by itself.
  Scores go up only when candidates agree with more of your picks. A coherent path (Matrix → Terminator → T2)
  stays in the 90s; a path that pulls two ways (Matrix → Inception) honestly drops to the 40s–50s.

## Attribution

This product uses the TMDB API but is not endorsed or certified by TMDB.
Streaming availability data is provided by JustWatch via TMDB.

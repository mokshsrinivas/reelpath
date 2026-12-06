# Reelpath

Enter a movie or TV show and explore an interactive network of recommendations. Every title you click
sharpens a taste profile built from your **whole path**, so recommendations (and their confidence scores)
get more specific the deeper you go. Stop when you find something, and get a "Watch this" card with where
it's streaming.

> Status: **Phase 1** (scaffold, TMDB client with caching, search autocomplete, details endpoint).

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
components/                  client UI (SearchBox, TitlePreview, …)
lib/
  types.ts                   Title / TitleSummary, composite keys "movie:603" | "tv:1396"
  config.ts                  tunables (MIN_VOTE_COUNT, region, TTLs, concurrency)
  tmdb-normalize.ts          pure TMDB JSON → internal types (unit tested)
  server/tmdb.ts             TMDB client: SQLite cache, request de-duping, concurrency limit, 429 retry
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

_Coming in Phases 2–4._

## Attribution

This product uses the TMDB API but is not endorsed or certified by TMDB.
Streaming availability data is provided by JustWatch via TMDB.

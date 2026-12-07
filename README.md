# Reelpath

Enter a movie, TV show **or song** and explore an interactive network of recommendations. Every title you click
sharpens a taste profile built from your **whole path**, so recommendations (and their confidence scores)
get more specific the deeper you go. Stop when you find something, and get a "Watch this" card with where
it's streaming. In **Songs** mode, Gemini listens to every song's 30-second preview, so the network follows how
songs *sound and feel*, and you can play any of them.

> Status: Phases 1–5 complete, plus "Not for me", trailers + watchlist, and **Songs mode**.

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
| `GEMINI_API_KEY` | aistudio.google.com/apikey (embeddings, rerank, listening to songs) | Phase 3 |

Songs use Deezer's public API, which needs no key.

Optional, recommended for deploys: `TURSO_DATABASE_URL` + `TURSO_AUTH_TOKEN` for a permanent cache (see below).

Optional overrides: `GEMINI_EMBED_MODEL` (default `gemini-embedding-2`), `GEMINI_CHAT_MODEL` (default
`gemini-3.5-flash-lite`).

Keys are only read in `lib/server/*` (guarded by `server-only`). The browser talks only to `/api/*`.

## Scripts

- `npm run dev`: dev server
- `npm test`: Vitest unit tests
- `npm run typecheck` / `npm run lint`

## Architecture

```
app/
  api/search/route.ts        GET /api/search?q=…&kind=screen|song → movie + TV (TMDB) or song (Deezer) autocomplete
  api/title/[key]/route.ts   GET /api/title/movie:603 | song:<deezer id> → full normalized Title
  api/songs/preview/[id]     GET → 302 to a freshly signed 30-second Deezer MP3
  api/round/route.ts         POST /api/round {path, exclude, negatives, intent, filters} → center + 10 scored candidates
  api/why/route.ts           POST /api/why {path, chosen, intent} → "why it fits" for the Watch-this screen
  error.tsx                  last-resort error boundary (retry / start fresh)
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
  rerank.ts                  pure LLM rerank: prompt, JSON schema, validation, ±10 adjustments (unit tested)
  why.ts                     pure "why it fits" prompt + validation (unit tested)
  filters.ts                 pure filter logic: type / max runtime / year range (unit tested)
  server/llm.ts              Gemini Interactions API call for the rerank, cached by prompt hash
  fingerprint.ts / vectors.ts  title text for embedding; vector math
  server/cache.ts            two-tier cache: local better-sqlite3 (.cache/reelpath.sqlite, /tmp on Vercel)
                             + Turso (libSQL) when configured, permanent and shared
  songs.ts                   pure song helpers: Deezer → Title, listening-notes schema/validation, fingerprint,
                             listening-notes similarity, popularity prior (unit tested)
  server/deezer.ts           Deezer client (search, track, artist radio/related/top, previews), cached
  server/songs.ts            Gemini listening to previews (cached forever), song search + lookup
  server/song-round.ts       songs round: Deezer pool + sound similarity + rerank, playlist seeds, ≥ 5 songs
  player.ts                  one shared <audio> for previews (Zustand)
tests/                       Vitest
```

Title details are fetched in one call using `append_to_response=keywords,credits,watch/providers`, then
cached for a week, so the same title is never fetched twice.

## Deploying (Vercel)

GitHub Pages can't run this app because it needs server routes to keep the API keys private, so it's
deployed on Vercel instead:

1. On [vercel.com/new](https://vercel.com/new), import this GitHub repo (framework auto-detects as Next.js).
2. Under **Environment Variables**, add `TMDB_API_KEY` and `GEMINI_API_KEY`.
3. Deploy. Every push to `main` redeploys automatically.

On Vercel the local SQLite cache lives in `/tmp`, so it's per-instance and resets on cold starts. Add a
**Turso** database (`TURSO_DATABASE_URL`, `TURSO_AUTH_TOKEN`) to make the cache permanent and shared.

### Permanent cache (Turso)

Every TMDB/Deezer response, Gemini result (rerank, "why it fits", song listening notes) and embedding is cached.
Without Turso, a Vercel cold start forgets all of it and pays again, which is what burns through Gemini's free-tier
daily limits. With Turso:

- **Reads:** local SQLite first (fast), then Turso; a Turso hit is copied down to local.
- **Writes:** local and Turso. Entries that live under an hour (Deezer's signed preview URLs) stay local only.
- **Shared:** local dev and all Vercel instances use the same database, so a song listened to anywhere is
  listened to once, ever. Expired rows are cleared now and then.
- **Best effort:** if Turso is unreachable, the app keeps working on the local cache, logs a warning, and retries
  Turso after a minute.

Setup: create a database at [app.turso.tech](https://app.turso.tech) (the free plan is plenty), copy its URL
(`libsql://…turso.io`) and create a database token. Add both to `.env.local` and to Vercel's environment variables.
Tables are created automatically on first use. Restart `npm run dev` after adding them.

## How the scoring works

**Path.** The titles you click, seed first. The latest pick weighs 1 and each earlier pick 0.75× the one
after it, so the seed still matters but less over time.

**Title embedding.** Each title becomes a text fingerprint,
`{title} ({year}, {Movie|TV series}). Genres: … Keywords: … Director/Creator: … Cast: … Overview: …`,
embedded with Gemini `gemini-embedding-2` at 768 dimensions. Vectors are cached in SQLite, keyed by model, size
and a hash of the text, so a title is never embedded twice.

**Taste profile.**
`profile = normalize( Σ wᵢ·vᵢ − Σ negatives )`. A title that was shown but not picked pulls the profile away
by 0.15 × the weight of the pick made in that round (recency-decayed like everything else), and only along
**what it has that the pick doesn't** (its component orthogonal to the pick). Skipped titles usually share the
pick's genre; subtracting them whole pushed the profile away from the theme you'd just chosen (measured: Breaking
Bad → Better Call Saul confidence fell 78 → 71). "Chose X over Y" now penalizes what makes Y different from X. A round's total
pull is capped at 0.3 × the pick's weight: with 9 skips a round, uncapped skips would outweigh the pick, and
since skipped titles share the pick's neighbourhood they'd push the profile right out of it. Only the last 4
completed rounds contribute.

**Candidate pool.** Union of TMDB `/recommendations` + `/similar` for the last 3 path titles, minus titles
already in the path, titles passed over twice, titles with fewer than 50 votes (`MIN_VOTE_COUNT`), and titles
with no poster. The pool is pre-ranked cheaply and the top 40 are fetched, embedded and scored.

**Confidence score (0–100).**

| Term         | Definition |
| ------------ | ---------- |
| `similarity` | `cosine(profile, candidate)` mapped linearly from 0.70 → 0 to 0.90 → 1 (fixed range; see below) |
| `tmdb`       | recency-weighted mean over the last 8 picks of how strongly each pick's TMDB lists include the candidate: 1.0 at the top of `/recommendations`, fading to 0.5 at the bottom; `/similar` hits count 0.6× |
| `quality`    | vote average mapped 5 → 0 … 8.5 → 1, times confidence `log10(votes+1)/4` (full at 10k votes) |
| `raw`        | `0.65·similarity + 0.20·tmdb + 0.15·quality` |
| `score`      | fixed logistic `100 / (1 + e^(−8·(raw − 0.45)))`, rounded |

- **Calibration is fixed, never fitted per round**, so the same raw value always means the same score. The cosine
  range and logistic were measured on real Gemini rounds (data below).
- **No depth bonus.** Every term is a normalized weighted mean or a fixed mapping; repeating the same pick five
  times gives exactly the same scores as picking it once (there's a unit test for that). Scores rise only when
  the profile gets more specific: consistent picks pull the profile toward one region, so on-theme candidates sit
  closer to it. A path that pulls two ways scores lower, honestly.
- **Fallback.** If Gemini is unavailable (no key, quota, outage), `similarity` falls back to genre + √keyword
  Jaccard overlap with the path, the negative signal is skipped, and the UI shows "Keyword mode".

**Each round** shows the top 8 by score plus 2 **wildcards** (dashed teal ring): from the remaining candidates,
titles with decent quality (≥ 0.45) that aren't unrelated (similarity ≥ 0.2), preferring a primary genre the
top 8 don't already cover. Wildcards show their real score, which is usually lower: that's the point. If too few
qualify, the quality bar is relaxed but the similarity floor isn't, so a round may show fewer than 2.

**Sparkline.** The header plots each round's *match confidence*, the mean score of its top 8 (wildcards
excluded), on a fixed 0–100 axis, so a rising line means confidence actually rose. (The single top score is a
poor trend signal: on almost any seed it's a sequel at 97–98, so it starts at the ceiling.)

**Calibration data** (Dec 2026, `gemini-embedding-2` @ 768-d, 8 unrelated seeds):

| Pair                                   | cosine p10 | median | p90  | max  |
| -------------------------------------- | ---------- | ------ | ---- | ---- |
| seed vs. its own top TMDB recs         | 0.76       | 0.785  | 0.85 | 0.91 |
| seed vs. other seeds' recs (unrelated) | 0.70       | 0.72   | 0.75 | 0.79 |

So similarity maps cosine 0.70 → 0 and 0.90 (sequel-level) → 1, and the logistic is
`100 / (1 + e^(−8·(raw − 0.45)))`. Observed round confidence (mean of top 8) in full sessions, skips included:

| Path                                         | Round confidence |
| -------------------------------------------- | ---------------- |
| Breaking Bad → Better Call Saul → Ozark      | 78 → 73 → 80     |
| The Matrix → Terminator 2 → The Terminator   | 76 → 86 → 82     |
| Toy Story → Up → Inside Out                  | 82 → 79 → 80     |
| The Matrix → Pride & Prejudice (two ways)    | 76 → 61          |

Skipped titles come back in later rounds with (rightly) lower scores, which pulls the mean down a few points
on round 2; the *ranking* gets sharper (after skipping the Toy Story sequels for Up, they drop from 98 to the
high 80s and round 3 surfaces Inside Out 2, Monsters, Inc. and Elio). Contradictory paths drop clearly.

**Stated likes (intent).** After picking the seed you're asked what you love about it: curated vibe chips
(Mind-bending, Slow burn, Dark humor, …), the seed's own TMDB keywords as chips, and free text. It's optional,
kept for the whole session, and editable any time from the "Looking for" bar (editing re-scores the current
round). It's used two ways:

- *Embedding:* the text is embedded ("What I want to watch: …") and the profile rotates by a fixed
  `atan(0.2)` ≈ 11° toward what it adds beyond the path (its component orthogonal to the profile).
- *Re-centering:* any intent text shares a generic "a film I'd watch" direction with every candidate, so the tilt
  alone raised **all** similarities (measured on The Matrix: round confidence 76 → 84 for "philosophical" *and*
  76 → 85 for "explosions"). Cosines from the tilted profile are therefore shifted so their round mean matches the
  untilted profile's: the intent **reorders** candidates, it doesn't inflate them. After the fix: 76 → 75 / 75,
  with eXistenZ and Cloud Atlas rising for "philosophical, mind-bending" and Terminator 2 and Mad Max rising for
  "action, explosions".

**Gemini rerank (Phase 4).** After embedding scores, the top 20 candidates plus the round's likely wildcards go to
`gemini-3.5-flash-lite` with the path (title, year, one-line synopsis) and your stated likes. It returns, as
schema-validated JSON:

- an integer **adjustment** per candidate, clamped to **−10…+10** and added to the score. Most land in −3…+3, so
  the LLM nudges the ranking and can't invent confidence.
- a **reason** of at most 12 words, shown in the tooltip and side panel.
- a one-sentence **taste summary**, shown under the header.

The round is then re-selected (top 8 + wildcards) on the adjusted scores, and the side panel shows the
adjustment as "Gemini rerank ±N". Responses are cached by a hash of model + prompt, so revisiting a round costs
nothing. Any failure (no key, timeout of 12 s, bad JSON) falls back to the unadjusted scores without reasons.

*API note:* Google's docs now steer text generation to the **Interactions API** (`POST /v1beta/interactions`,
header `Api-Revision: 2026-05-20`, structured output via `response_format`), and list `gemini-2.5-flash` as
deprecated, so that's what's used instead of the older `generateContent`. Expect around 1.5–2 s per uncached
round.

## Not for me (dislikes)

Every candidate's side panel has a **Not for me** button. The title disappears at once, is never shown again in
the session, and the round is re-scored. An "Undo" toast appears for a few seconds, and the **Not for me (n)** chip
under the header lists hidden titles, each restorable. "Start over" clears them.

A dislike is a much stronger signal than a passive skip:

- *Profile:* each disliked title pulls the profile away from **what it has that your taste doesn't** (its
  component orthogonal to the profile), at 0.5× the unit profile, capped at 1.0 across all dislikes. What it
  shares with your path (usually the theme you're exploring) isn't penalized. Like stated likes, the effect is
  re-centered so it reorders the round instead of lowering every score.
- *Rerank:* the titles are listed to Gemini as "NOT FOR ME", with an instruction to push down candidates that
  resemble them in the ways they differ from the path.

Measured on The Matrix: disliking Terminator 2 drops The Terminator from 82 to 46 (it falls to a wildcard),
lifts Cloud Atlas 73 → 86 and eXistenZ 67 → 76, and Gemini nudges RoboCop down; round confidence 76 → 74.
Disliking Mad Max: Fury Road barely moves the rest, because it's less like the other candidates.

## Trailers and watchlist

- **Trailer:** the TMDB details call also appends `videos`; the best YouTube trailer is picked (Trailer over Teaser,
  official, English, not a re-release or anniversary spot, not titled "teaser", earliest upload wins ties, so you
  get the original release trailer or season 1 for TV). "Trailer" in the side panel, Watch-this screen and
  watchlist opens it in a modal using YouTube's privacy-enhanced `youtube-nocookie.com` embed. Titles TMDB has no
  trailer for show no button.
- **Watchlist:** "Watchlist" in the side panel or Watch-this screen saves a title (with Gemini's reason, if any) to
  `localStorage`, so it survives across sessions on this device. The bookmark button in the header (also on the
  landing page) opens a drawer with each saved title's trailer, **Explore from here** (starts a new path from it)
  and Remove.

## Filters

Movies / TV / both, max runtime (movies only, since TV runtimes are per episode), and a release-year range, from
the **Filters** button in the header. They're applied on the server before scoring, are part of the round's
signature (changing them re-scores the current round), and persist across "Start over".

TMDB's `/recommendations` and `/similar` never cross media types, so "TV only" from a movie path would be empty.
When filters leave fewer than 20 candidates, the pool is topped up from TMDB **`/discover`**: one call per
keyword (top 8) of each recent pick, ranked by how many of its keywords a title shares. Those titles get no
TMDB-agreement credit, so they score on content fit and quality alone, usually lower. (From The Matrix, "TV only"
surfaces Battlestar Galactica, Cyberpunk: Edgerunners, Person of Interest, Black Mirror and Westworld at around 25–33.)
The filter menu says so.

## Watch this

The end screen shows the poster, a Gemini-written **"why it fits your path"** (a headline, 2–3 sentences, and up to
three links back to specific titles in your path, validated with zod), the match score, streaming providers
(plus rent/buy) with logos, and the path you took. If Gemini is unavailable it falls back to the rerank reason
and taste summary. "Back to the network" undoes the choice.

## UI states

- **Recentering:** after "Go deeper" the picked node glides to the center and grows while everything else fades,
  then the new round's nodes bloom outward from it (draw-time easing, so it's smooth even while the force layout
  settles). Respects `prefers-reduced-motion`.
- **Loading:** a skeleton network on first load, placeholder keyword chips, a "why it fits" text skeleton,
  and "Re-scoring for your changes…" when likes or filters change (the old round stays visible, dimmed).
- **Errors:** offline vs. server errors are told apart, with "Try again" and "Go back a step". An empty
  filtered round offers "Clear filters". `app/error.tsx` catches render crashes (e.g. a corrupted saved session)
  with "Start fresh". Next 16's error boundary prop is `retry` (it used to be `reset`).
- **Mobile:** the side panel becomes a bottom sheet; the header drops the logo and the sparkline and turns
  "Start over" into an icon.

Wildcards never pad with an unrelated title: if too few candidates qualify, a round shows fewer wildcards.

## Songs mode

Switch **Movies & TV | Songs** on the landing page. The flow is the same: pick a seed song → say what you love about
it (sound/feeling chips such as *Melancholic*, *Driving beat*, *Raw vocals*, plus the seed's own moods and
instruments) → explore the network → **Go deeper** → **Listen to this**. A session is all songs or all movies/TV.

**Data: Deezer.** Search, metadata, album covers and 30-second previews come from Deezer's public API (no key).
Spotify's audio-features and recommendations endpoints are closed to new apps, so there are no off-the-shelf
"danceability" numbers to use; Gemini listens instead. Deezer signs preview URLs for ~15 minutes, so the browser
plays them through `/api/songs/preview/[id]`, which fetches a fresh one and redirects.

**Listening.** For each song, its preview MP3 goes to Gemini (`gemini-3.5-flash-lite`, Interactions API, audio
input, `store: false`) with a JSON schema: tempo, key, energy, valence, danceability, acousticness, instruments,
vocals, production, genres, moods and one or two sentences on what it evokes. The instruction is to describe what
it *hears*, not what it knows about the song. The notes are cached forever (a recording doesn't change), so each
song is listened to once. Clips go 3 per request, up to 8 requests at a time. Latency grows roughly linearly with
clips per request (1 clip ≈ 4–8 s, 8 clips ≈ 54 s), so one clip per request is fastest, but the free tier allows only
15 requests/minute and 500/day for `gemini-3.5-flash-lite`, and one-per-request (24 for a cold round) blew through
both. 3 per request keeps a cold round to ~8 requests. A 503 "high demand" or a per-minute 429 ("retry in 7s") is
retried once after the suggested wait; a daily limit is not, and those songs stay unheard until it resets. Each clip
costs ~750 input tokens (32 tokens per second of audio).

**A round.**

- *Pool:* for the last 3 songs, Deezer's artist radio (similar-sounding tracks across artists), the top tracks
  of 8 related artists and the artist's own top tracks, minus the path (any version of it: remasters/live collapse),
  repeat skips and "not for me". Pre-ranked by list agreement, max 3 per artist, top 24 are listened to.
- *Similarity:* half the embedding of the listening notes (the fingerprint has no title or artist, only the sound)
  against the same recency-weighted taste profile as films, with skips, stated likes and dislikes; half a
  **listening-notes match**: the audio numbers plus word-stem overlap of moods, genres and instruments.
- *Agreement* (the TMDB slot): how high the song sits in those Deezer lists. *Quality* becomes **popularity**
  (log Deezer rank: 100k → 0, 700k → 0.7, 1.6M+ → 1).
- Same calibration, same Gemini rerank (±10 with a reason about the sound, using a music-specific instruction),
  at most 2 songs per artist.
- **At least 5 songs, always.** If exclusions (repeat skips, "not for me") or failed listens leave fewer than 5, the
  round widens step by step until it has them: first adding related artists' radios and Deezer searches for the
  songs' genres (and allowing 3 per artist), then also songs Gemini couldn't listen to, with no per-artist limit.
  Unheard songs have no sound match, so they score low; the score says so rather than hiding them.

**Start from a playlist.** On the Songs landing page, **+** on a search result adds it to a playlist (up to 10;
each can be previewed or removed). With 2+ songs, **Start from this playlist's vibe** makes the playlist one
starting step:

- The first round's center is "Your playlist" (a cover mosaic; click it to see and play its songs).
- Its pool is all the playlist songs' Deezer neighbours, merged round-robin so each song contributes equally
  (the first 6 songs feed the pool).
- In the taste profile the playlist is **one step**: the normalized mean of its songs' vectors, and the
  listening-notes match is the mean over its songs. So it weighs like a single pick, and after a few picks your
  recent choices lead, as usual.
- "What do you love about this playlist?" suggests the moods/instruments most of its songs share. The rerank and
  "why it fits" prompts list it as a starting playlist whose shared vibe matters.
- The breadcrumb shows it as one "Playlist · n" step (jumping back returns to the playlist round), and so do
  the sparkline and "How you got here".

Measured on Holocene (Bon Iver): the listening-notes match rates Deezer's neighbours (S. Carey, Novo Amor, Volcano
Choir, Gregory Alan Isakov…) 0.45–0.68 and unrelated songs 0.30–0.36 (Blinding Lights 0.36, Lose Yourself 0.31,
Da Funk 0.30), so it maps 0.35 → 0 and 0.75 → 1. **The embedding range for songs (0.80–0.95) is provisional:** the
free-tier embedding quota (1,000 requests/day) ran out while this was being built, so it hasn't been measured yet;
the 50/50 blend with the calibrated listening-notes match keeps a wrong guess from dominating. Without embeddings
the round runs on the listening-notes match alone ("Listening-notes mode").

**Speed.** A cold round listens to up to 24 new songs (≈ 20–60 s depending on Gemini's load); later rounds reuse
most notes and take a few seconds. The loading pill says it's listening.

**UI.** Play buttons (with a progress ring) in search results, the side panel, the end screen and the watchlist; one
clip plays at a time, with a "now playing" pill. The side panel and end screen show what Gemini heard (evokes line,
mood chips, energy/mood/groove/texture meters, tempo/key, sounds, vocals, production) and link to the full song on
Deezer. Movie filters are hidden in Songs mode.

## Attribution

This product uses the TMDB API but is not endorsed or certified by TMDB.
Streaming availability data is provided by JustWatch via TMDB.
Song data, covers and previews from Deezer.

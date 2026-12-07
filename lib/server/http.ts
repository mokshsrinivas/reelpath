import "server-only";
import { MissingEnvError } from "./env";
import { DeezerError } from "./deezer";
import { TmdbError } from "./tmdb";

/** Turn thrown errors into a JSON response the client can show. Never leaks keys. */
export function errorResponse(err: unknown): Response {
  if (err instanceof MissingEnvError) {
    return Response.json({ error: err.message, code: "missing_env" }, { status: 500 });
  }
  if (err instanceof TmdbError) {
    const status = err.status === 404 ? 404 : 502;
    const message =
      err.status === 401
        ? "TMDB rejected the API key. Check TMDB_API_KEY in .env.local."
        : err.status === 404
          ? "Title not found on TMDB."
          : "TMDB request failed. Try again in a moment.";
    console.error(err.message);
    return Response.json({ error: message, code: "tmdb" }, { status });
  }
  if (err instanceof DeezerError) {
    console.error(err.message);
    return Response.json(
      { error: err.status === 404 ? "Song not found on Deezer." : "Deezer request failed. Try again in a moment.", code: "deezer" },
      { status: err.status === 404 ? 404 : 502 },
    );
  }
  console.error(err);
  return Response.json({ error: "Unexpected server error.", code: "internal" }, { status: 500 });
}

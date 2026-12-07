import type { NextRequest } from "next/server";
import { SEARCH_MIN_CHARS } from "@/lib/config";
import { errorResponse } from "@/lib/server/http";
import { searchSongs } from "@/lib/server/songs";
import { searchTitles } from "@/lib/server/tmdb";

/** GET /api/search?q=…&kind=screen|song */
export async function GET(request: NextRequest) {
  const q = request.nextUrl.searchParams.get("q")?.trim() ?? "";
  const kind = request.nextUrl.searchParams.get("kind") === "song" ? "song" : "screen";
  if (q.length < SEARCH_MIN_CHARS) return Response.json({ results: [] });
  if (q.length > 100) return Response.json({ error: "Query too long." }, { status: 400 });

  try {
    const results = kind === "song" ? await searchSongs(q) : await searchTitles(q);
    return Response.json({ results });
  } catch (err) {
    return errorResponse(err);
  }
}

import type { NextRequest } from "next/server";
import { SEARCH_MIN_CHARS } from "@/lib/config";
import { errorResponse } from "@/lib/server/http";
import { searchTitles } from "@/lib/server/tmdb";

export async function GET(request: NextRequest) {
  const q = request.nextUrl.searchParams.get("q")?.trim() ?? "";
  if (q.length < SEARCH_MIN_CHARS) return Response.json({ results: [] });
  if (q.length > 100) return Response.json({ error: "Query too long." }, { status: 400 });

  try {
    const results = await searchTitles(q);
    return Response.json({ results });
  } catch (err) {
    return errorResponse(err);
  }
}

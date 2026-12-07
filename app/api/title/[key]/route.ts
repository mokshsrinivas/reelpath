import type { NextRequest } from "next/server";
import { errorResponse } from "@/lib/server/http";
import { getSong } from "@/lib/server/songs";
import { getTitle } from "@/lib/server/tmdb";
import { parseTitleKey } from "@/lib/types";

/** GET /api/title/movie:603 (or song:<deezer id>) → full normalized Title. Songs include Gemini's listening notes. */
export async function GET(_req: NextRequest, ctx: RouteContext<"/api/title/[key]">) {
  const { key } = await ctx.params;
  const parsed = parseTitleKey(decodeURIComponent(key));
  if (!parsed) {
    return Response.json({ error: 'Invalid key. Expected "movie:<id>", "tv:<id>" or "song:<id>".' }, { status: 400 });
  }
  try {
    const title = parsed.mediaType === "song" ? await getSong(parsed.id) : await getTitle(parsed.mediaType, parsed.id);
    return Response.json({ title });
  } catch (err) {
    return errorResponse(err);
  }
}

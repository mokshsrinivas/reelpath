import type { NextRequest } from "next/server";
import { errorResponse } from "@/lib/server/http";
import { freshPreviewUrl } from "@/lib/server/deezer";

/**
 * GET /api/songs/preview/75812668 → 302 to a freshly signed 30-second Deezer MP3.
 * Deezer's preview links expire after ~15 minutes, so the client never stores them.
 */
export async function GET(_req: NextRequest, ctx: RouteContext<"/api/songs/preview/[id]">) {
  const { id } = await ctx.params;
  if (!/^\d{1,12}$/.test(id)) return Response.json({ error: "Invalid song id." }, { status: 400 });
  try {
    const url = await freshPreviewUrl(Number(id));
    if (!url) return Response.json({ error: "No preview for this song." }, { status: 404 });
    return new Response(null, { status: 302, headers: { location: url, "cache-control": "private, max-age=300" } });
  } catch (err) {
    return errorResponse(err);
  }
}

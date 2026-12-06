import { z } from "zod";
import { MAX_INTENT_CHARS } from "@/lib/config";
import { errorResponse } from "@/lib/server/http";
import { explainChoice } from "@/lib/server/llm";
import { getTitles } from "@/lib/server/tmdb";
import { parseTitleKey, type MediaType, type TitleKey } from "@/lib/types";

const key = z.string().regex(/^(movie|tv):\d{1,10}$/) as unknown as z.ZodType<TitleKey>;
const Body = z.object({
  path: z.array(key).min(1).max(50),
  chosen: key,
  intent: z.string().max(MAX_INTENT_CHARS).default(""),
});

const ref = (k: TitleKey) => parseTitleKey(k) as { mediaType: MediaType; id: number };

/** POST /api/why { path, chosen, intent } → { headline, why, threads } (503 if Gemini is unavailable) */
export async function POST(request: Request) {
  let body: z.infer<typeof Body>;
  try {
    body = Body.parse(await request.json());
  } catch {
    return Response.json({ error: "Invalid request body." }, { status: 400 });
  }
  let titles;
  try {
    titles = await getTitles([...body.path, body.chosen].map(ref));
  } catch (err) {
    return errorResponse(err);
  }
  const chosen = titles.pop()!;
  try {
    return Response.json(await explainChoice({ path: titles, intent: body.intent, chosen }));
  } catch (err) {
    console.warn(`[why] Gemini unavailable: ${err instanceof Error ? err.message : err}`);
    return Response.json({ error: "Explanation unavailable.", code: "llm" }, { status: 503 });
  }
}

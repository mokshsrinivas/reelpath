import { z } from "zod";
import { MAX_INTENT_CHARS } from "@/lib/config";
import { errorResponse } from "@/lib/server/http";
import { explainChoice } from "@/lib/server/llm";
import { getAnyTitles } from "@/lib/server/titles";
import { TITLE_KEY_RE, type TitleKey } from "@/lib/types";

const key = z.string().regex(TITLE_KEY_RE) as unknown as z.ZodType<TitleKey>;
const Body = z.object({
  path: z.array(key).min(1).max(50),
  chosen: key,
  intent: z.string().max(MAX_INTENT_CHARS).default(""),
  seedCount: z.number().int().min(1).max(50).default(1),
});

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
    titles = await getAnyTitles([...body.path, body.chosen]);
  } catch (err) {
    return errorResponse(err);
  }
  const chosen = titles.pop()!;
  try {
    return Response.json(await explainChoice({ path: titles, intent: body.intent, chosen, seedCount: Math.min(body.seedCount, titles.length) }));
  } catch (err) {
    console.warn(`[why] Gemini unavailable: ${err instanceof Error ? err.message : err}`);
    return Response.json({ error: "Explanation unavailable.", code: "llm" }, { status: 503 });
  }
}

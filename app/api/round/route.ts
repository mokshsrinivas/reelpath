import { z } from "zod";
import { MAX_INTENT_CHARS } from "@/lib/config";
import { FiltersSchema, cleanFilters } from "@/lib/filters";
import { errorResponse } from "@/lib/server/http";
import { buildRound } from "@/lib/server/round";
import type { TitleKey } from "@/lib/types";

const key = z.string().regex(/^(movie|tv):\d{1,10}$/) as unknown as z.ZodType<TitleKey>;

const Body = z.object({
  path: z.array(key).min(1).max(50),
  exclude: z.array(key).max(500).default([]),
  negatives: z
    .array(z.object({ key, round: z.number().int().min(0).max(50) }))
    .max(200)
    .default([]),
  /** What the user said they like (chips + free text). */
  intent: z.string().max(MAX_INTENT_CHARS).default(""),
  filters: FiltersSchema,
  /** Titles marked "Not for me". */
  disliked: z.array(key).max(200).default([]),
});

/** POST /api/round { path: ["movie:603", …], exclude, negatives, intent } → RoundResult */
export async function POST(request: Request) {
  let body: z.infer<typeof Body>;
  try {
    body = Body.parse(await request.json());
  } catch {
    return Response.json({ error: "Invalid request body." }, { status: 400 });
  }
  try {
    return Response.json(await buildRound({ ...body, filters: cleanFilters(body.filters) }));
  } catch (err) {
    return errorResponse(err);
  }
}

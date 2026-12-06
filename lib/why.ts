/**
 * "Why it fits": a short explanation of how the chosen title connects to the path.
 * Pure prompt building + validation; the Gemini call is in lib/server/llm.ts.
 */
import { z } from "zod";
import { clip, label, oneLine } from "./rerank";

import type { Title } from "./types";

export interface WhyInput {
  path: Title[];
  intent: string;
  chosen: Title;
}

export interface WhyThread {
  /** A title from the path (exact title text). */
  from: string;
  link: string;
}

export interface WhyResult {
  headline: string;
  why: string;
  threads: WhyThread[];
}

export const WHY_SYSTEM_INSTRUCTION = `You explain a movie/TV recommendation to the person who found it.
They started from one title and clicked through a path of titles they liked, then chose a final title to watch.
Return:
- "headline": at most 8 words, a crisp hook for why this is the right pick. No title names.
- "why": 2 or 3 sentences, second person, specific and concrete about what the chosen title shares with their path and stated likes. No hype words ("masterpiece", "must-watch"), no spoilers.
- "threads": up to 3 items linking a path title to the choice: "from" is that path title exactly as given, "link" is at most 10 words on what connects them.`;

export function buildWhyPrompt({ path, intent, chosen }: WhyInput): string {
  return [
    "PATH (oldest first):",
    ...path.map((t, i) => `${i + 1}. ${label(t)}: ${oneLine(t, 140)}`),
    "",
    `STATED LIKES: ${intent.trim() ? clip(intent.trim(), 300) : "(none given)"}`,
    "",
    `CHOSEN: ${label(chosen)} | ${chosen.genres.slice(0, 3).join(", ") || "n/a"} | ${clip(chosen.overview.replace(/\s+/g, " "), 400)}`,
  ].join("\n");
}

export const WHY_JSON_SCHEMA = {
  type: "object",
  properties: {
    headline: { type: "string" },
    why: { type: "string" },
    threads: {
      type: "array",
      items: {
        type: "object",
        properties: { from: { type: "string" }, link: { type: "string" } },
        required: ["from", "link"],
      },
    },
  },
  required: ["headline", "why", "threads"],
} as const;

const Schema = z.object({
  headline: z.string().min(1).max(200),
  why: z.string().min(1).max(1200),
  threads: z.array(z.object({ from: z.string(), link: z.string() })).max(10),
});

/** Clip at a word boundary with an ellipsis (models overshoot word limits; never cut mid-word). */
export function clipWords(s: string, maxChars: number): string {
  const t = s.replace(/\s+/g, " ").trim();
  if (t.length <= maxChars) return t;
  const cut = t.slice(0, maxChars - 1);
  return cut.slice(0, Math.max(cut.lastIndexOf(" "), 1)).replace(/[,;:.\s]+$/, "") + "…";
}

/** "The Matrix (1999, film)" → "the matrix": models echo the prompt's label format. */
const bareTitle = (s: string) => s.trim().replace(/\s*\([^)]*\)\s*$/, "").toLowerCase();

/** Validate; keep only threads that name a real path title (case-insensitive), max 3. */
export function parseWhyResponse(raw: unknown, pathTitles: string[]): WhyResult {
  const d = Schema.parse(raw);
  const byLower = new Map(pathTitles.map((t) => [t.toLowerCase(), t]));
  const find = (from: string) => byLower.get(from.trim().toLowerCase()) ?? byLower.get(bareTitle(from));
  const seen = new Set<string>();
  const threads: WhyThread[] = [];
  for (const t of d.threads) {
    const from = find(t.from);
    if (!from || seen.has(from) || !t.link.trim()) continue;
    seen.add(from);
    threads.push({ from, link: clipWords(t.link, 90).replace(/\.$/, "") });
    if (threads.length === 3) break;
  }
  return { headline: clipWords(d.headline, 80).replace(/\.$/, ""), why: clipWords(d.why, 600), threads };
}

import "server-only";
import { createHash } from "node:crypto";
import { LLM } from "../config";
import {
  RERANK_JSON_SCHEMA,
  SONG_SYSTEM_INSTRUCTION,
  SYSTEM_INSTRUCTION,
  buildRerankPrompt,
  parseRerankResponse,
  type RerankInput,
  type RerankResult,
} from "../rerank";
import { kindOf } from "../types";
import { usageFromInteraction } from "../usage";
import { SONG_WHY_SYSTEM_INSTRUCTION, WHY_JSON_SCHEMA, WHY_SYSTEM_INSTRUCTION, buildWhyPrompt, parseWhyResponse, type WhyInput, type WhyResult } from "../why";
import { cached } from "./cache";
import { env } from "./env";
import { logUsage } from "./usage";

/**
 * Gemini text generation via the Interactions API (POST /v1beta/interactions),
 * which Google's docs recommend as of Dec 2026. Verified live with
 * gemini-3.5-flash-lite + a JSON response schema.
 */

const API = "https://generativelanguage.googleapis.com/v1beta/interactions";
const API_REVISION = "2026-05-20";

const model = () => process.env.GEMINI_CHAT_MODEL?.trim() || LLM.model;

interface InteractionResponse {
  status?: string;
  usage?: unknown;
  steps?: { type?: string; content?: { type?: string; text?: string }[] }[];
  error?: { message?: string };
}

/** A multimodal input part (Interactions API). */
export type InputPart = { type: "text"; text: string } | { type: "audio"; data: string; mime_type: string };

/** `label` names the call in the usage log (rerank, why, analysis…). */
export async function generateJson(
  label: string,
  system: string,
  input: string | InputPart[],
  schema: object,
  timeoutMs: number = LLM.timeoutMs,
): Promise<unknown> {
  const m = model();
  const res = await fetch(API, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-goog-api-key": env.geminiKey(),
      "Api-Revision": API_REVISION,
    },
    body: JSON.stringify({
      model: m,
      system_instruction: system,
      input,
      response_format: { type: "text", mime_type: "application/json", schema },
      // Interactions are stored server-side by default; we never need them again.
      store: false,
    }),
    signal: AbortSignal.timeout(timeoutMs),
    cache: "no-store",
  });
  const body = (await res.json().catch(() => ({}))) as InteractionResponse;
  if (!res.ok) throw new Error(`Gemini ${res.status}: ${body.error?.message ?? res.statusText}`);
  logUsage(label, m, usageFromInteraction(body.usage));
  const text = (body.steps ?? [])
    .filter((s) => s.type === "model_output")
    .flatMap((s) => s.content ?? [])
    .filter((c) => c.type === "text" && c.text)
    .map((c) => c.text)
    .join("");
  if (!text) throw new Error(`Gemini returned no text (status ${body.status ?? "unknown"})`);
  return JSON.parse(text);
}

/** JSON generation cached by (kind, model, system + prompt). */
function cachedJson(kind: string, system: string, prompt: string, schema: object): Promise<unknown> {
  const m = model();
  const key = `llm:${kind}:${m}:${createHash("sha1").update(system + prompt).digest("hex")}`;
  return cached(key, LLM.cacheTtlSeconds, () => generateJson(kind, system, prompt, schema));
}

/** "Why it fits" for the Watch-this screen. Throws on any failure. */
export async function explainChoice(input: WhyInput): Promise<WhyResult> {
  const system = kindOf(input.chosen) === "song" ? SONG_WHY_SYSTEM_INSTRUCTION : WHY_SYSTEM_INSTRUCTION;
  const raw = await cachedJson("why", system, buildWhyPrompt(input), WHY_JSON_SCHEMA);
  return parseWhyResponse(raw, input.path.map((t) => t.title));
}

/** Rerank + reasons + taste summary. Cached by (model, prompt). Throws on any failure. */
export async function rerank(input: RerankInput): Promise<RerankResult> {
  const song = input.path[0] && kindOf(input.path[0]) === "song";
  const raw = await cachedJson("rerank", song ? SONG_SYSTEM_INSTRUCTION : SYSTEM_INSTRUCTION, buildRerankPrompt(input), RERANK_JSON_SCHEMA);
  return parseRerankResponse(
    raw,
    input.candidates.map((c) => c.title.key),
  );
}

import "server-only";
import { createHash } from "node:crypto";
import { LLM } from "../config";
import {
  RERANK_JSON_SCHEMA,
  SYSTEM_INSTRUCTION,
  buildRerankPrompt,
  parseRerankResponse,
  type RerankInput,
  type RerankResult,
} from "../rerank";
import { cached } from "./cache";
import { env } from "./env";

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
  steps?: { type?: string; content?: { type?: string; text?: string }[] }[];
  error?: { message?: string };
}

async function generateJson(system: string, input: string, schema: object): Promise<unknown> {
  const res = await fetch(API, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-goog-api-key": env.geminiKey(),
      "Api-Revision": API_REVISION,
    },
    body: JSON.stringify({
      model: model(),
      system_instruction: system,
      input,
      response_format: { type: "text", mime_type: "application/json", schema },
    }),
    signal: AbortSignal.timeout(LLM.timeoutMs),
    cache: "no-store",
  });
  const body = (await res.json().catch(() => ({}))) as InteractionResponse;
  if (!res.ok) throw new Error(`Gemini ${res.status}: ${body.error?.message ?? res.statusText}`);
  const text = (body.steps ?? [])
    .filter((s) => s.type === "model_output")
    .flatMap((s) => s.content ?? [])
    .filter((c) => c.type === "text" && c.text)
    .map((c) => c.text)
    .join("");
  if (!text) throw new Error(`Gemini returned no text (status ${body.status ?? "unknown"})`);
  return JSON.parse(text);
}

/** Rerank + reasons + taste summary. Cached by (model, prompt). Throws on any failure. */
export async function rerank(input: RerankInput): Promise<RerankResult> {
  const prompt = buildRerankPrompt(input);
  const m = model();
  const key = `llm:rerank:${m}:${createHash("sha1").update(SYSTEM_INSTRUCTION + prompt).digest("hex")}`;
  const raw = await cached(key, LLM.cacheTtlSeconds, () => generateJson(SYSTEM_INSTRUCTION, prompt, RERANK_JSON_SCHEMA));
  return parseRerankResponse(
    raw,
    input.candidates.map((c) => c.title.key),
  );
}

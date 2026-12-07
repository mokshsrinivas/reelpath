import { GEMINI_PRICES } from "./config";

/** Tokens one Gemini call used, normalized across the Interactions and embeddings APIs. */
export interface Usage {
  input: number;
  /** Part of `input` that was audio (priced separately on some models). */
  audioInput: number;
  output: number;
  thought: number;
}

/** Estimated paid-tier cost in USD, or undefined for a model without a known price. */
export function estimateCost(model: string, u: Usage): number | undefined {
  const p = GEMINI_PRICES[model];
  if (!p) return undefined;
  const audio = Math.min(u.audioInput, u.input);
  const inputCost = (u.input - audio) * p.input + audio * (p.audioInput ?? p.input);
  return (inputCost + (u.output + u.thought) * p.output) / 1_000_000;
}

type ModalityCount = { modality?: string; tokens?: number; tokenCount?: number };
const audioOf = (list: ModalityCount[] | undefined) =>
  (list ?? []).filter((m) => m.modality?.toLowerCase() === "audio").reduce((s, m) => s + (m.tokens ?? m.tokenCount ?? 0), 0);

/** `usage` from an Interactions API response. */
export function usageFromInteraction(u: unknown): Usage | undefined {
  if (!u || typeof u !== "object") return undefined;
  const x = u as {
    total_input_tokens?: number;
    total_output_tokens?: number;
    total_thought_tokens?: number;
    input_tokens_by_modality?: ModalityCount[];
  };
  return {
    input: x.total_input_tokens ?? 0,
    audioInput: audioOf(x.input_tokens_by_modality),
    output: x.total_output_tokens ?? 0,
    thought: x.total_thought_tokens ?? 0,
  };
}

/** `usageMetadata` from a batchEmbedContents response. */
export function usageFromEmbedding(u: unknown): Usage | undefined {
  if (!u || typeof u !== "object") return undefined;
  const x = u as { promptTokenCount?: number; promptTokenDetails?: ModalityCount[] };
  return { input: x.promptTokenCount ?? 0, audioInput: audioOf(x.promptTokenDetails), output: 0, thought: 0 };
}

export function formatUsd(n: number): string {
  return n >= 0.01 ? `$${n.toFixed(3)}` : `$${n.toFixed(5)}`;
}

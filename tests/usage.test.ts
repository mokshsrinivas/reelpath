import { describe, expect, it } from "vitest";
import { estimateCost, formatUsd, usageFromEmbedding, usageFromInteraction } from "@/lib/usage";

describe("Gemini usage", () => {
  it("reads an Interactions API usage block, including audio tokens", () => {
    const u = usageFromInteraction({
      total_input_tokens: 2400,
      input_tokens_by_modality: [
        { modality: "text", tokens: 150 },
        { modality: "audio", tokens: 2250 },
      ],
      total_output_tokens: 700,
      total_thought_tokens: 100,
    });
    expect(u).toEqual({ input: 2400, audioInput: 2250, output: 700, thought: 100 });
    expect(usageFromInteraction(undefined)).toBeUndefined();
  });

  it("reads embedding usageMetadata", () => {
    expect(usageFromEmbedding({ promptTokenCount: 42, promptTokenDetails: [{ modality: "TEXT", tokenCount: 42 }] })).toEqual({
      input: 42,
      audioInput: 0,
      output: 0,
      thought: 0,
    });
  });

  it("prices input, output and thinking tokens", () => {
    // flash-lite: $0.30/M in (audio too), $2.50/M out incl. thinking
    const cost = estimateCost("gemini-3.5-flash-lite", { input: 1_000_000, audioInput: 500_000, output: 100_000, thought: 100_000 });
    expect(cost).toBeCloseTo(0.3 + 0.5, 6);
    // embedding-2 prices audio input separately
    expect(estimateCost("gemini-embedding-2", { input: 1_000_000, audioInput: 0, output: 0, thought: 0 })).toBeCloseTo(0.2, 6);
    expect(estimateCost("unknown-model", { input: 1, audioInput: 0, output: 0, thought: 0 })).toBeUndefined();
  });

  it("formats small amounts with enough precision", () => {
    expect(formatUsd(0.00255)).toBe("$0.00255");
    expect(formatUsd(0.0312)).toBe("$0.031");
  });
});

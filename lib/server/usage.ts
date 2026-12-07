import "server-only";
import { estimateCost, formatUsd, type Usage } from "../usage";

/**
 * Logs every Gemini call's token usage with an estimated paid-tier cost, plus a running
 * total since the server started. Set GEMINI_USAGE_LOG=0 to silence it.
 *
 *   [gemini] analysis  gemini-3.5-flash-lite  in 2,412 (audio 2,250)  out 731  ≈ $0.00255 | since start: 14 calls ≈ $0.031
 */

// Survives dev hot reloads.
const g = globalThis as unknown as { __reelpathUsage?: { calls: number; cost: number } };

const n = (x: number) => x.toLocaleString("en-US");

export function logUsage(label: string, model: string, usage: Usage | undefined): void {
  if (!usage || process.env.GEMINI_USAGE_LOG === "0") return;
  const cost = estimateCost(model, usage) ?? 0;
  const t = (g.__reelpathUsage ??= { calls: 0, cost: 0 });
  t.calls += 1;
  t.cost += cost;

  const parts = [`in ${n(usage.input)}${usage.audioInput ? ` (audio ${n(usage.audioInput)})` : ""}`];
  if (usage.output) parts.push(`out ${n(usage.output)}`);
  if (usage.thought) parts.push(`think ${n(usage.thought)}`);
  console.log(
    `[gemini] ${label.padEnd(9)} ${model}  ${parts.join("  ")}  ≈ ${formatUsd(cost)} | since start: ${t.calls} calls ≈ ${formatUsd(t.cost)}`,
  );
}

"use client";

import { useState } from "react";

const W = 76;
const H = 24;
const PAD = 3;

/**
 * Round confidence (mean score of the top 8 matches) per round. The y-axis is fixed at 0–100 (never auto-scaled),
 * so a rising line means scores really rose, not that the axis zoomed in.
 */
export function Sparkline({ values, labels }: { values: number[]; labels: string[] }) {
  const [hover, setHover] = useState<number | null>(null);
  if (values.length === 0) return null;

  const x = (i: number) => (values.length === 1 ? W / 2 : PAD + (i / (values.length - 1)) * (W - PAD * 2));
  const y = (v: number) => PAD + (1 - v / 100) * (H - PAD * 2);
  const d = values.map((v, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(" ");
  const last = values[values.length - 1];
  const delta = values.length > 1 ? last - values[values.length - 2] : 0;
  const shown = hover ?? values.length - 1;

  return (
    <div
      className="relative hidden shrink-0 items-center gap-2 rounded-full border border-border/70 px-2.5 py-1 sm:flex"
      aria-label={`Average top-8 match score by round: ${values.join(", ")}`}
      role="img"
    >
      <span className="text-[10px] leading-tight text-muted">
        Match
        <br />
        confidence
      </span>
      <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} className="overflow-visible" onMouseLeave={() => setHover(null)}>
        {/* recessive 50-line reference */}
        <line x1={0} x2={W} y1={y(50)} y2={y(50)} stroke="currentColor" className="text-border" strokeDasharray="2 3" strokeWidth={1} />
        <path d={d} fill="none" stroke="var(--accent)" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
        <circle cx={x(shown)} cy={y(values[shown])} r={3} fill="var(--accent)" stroke="var(--background)" strokeWidth={2} />
        {/* hit targets larger than the marks */}
        {values.map((v, i) => (
          <rect
            key={i}
            x={x(i) - W / values.length / 2}
            y={0}
            width={W / values.length}
            height={H}
            fill="transparent"
            onMouseEnter={() => setHover(i)}
          />
        ))}
      </svg>
      <span className="min-w-[2.25rem] text-right text-sm font-semibold tabular-nums text-foreground">
        {values[shown]}
        {hover === null && delta !== 0 && (
          <span className={`ml-0.5 text-[10px] font-medium ${delta > 0 ? "text-accent-2" : "text-muted"}`}>
            {delta > 0 ? "▲" : "▼"}
            {Math.abs(delta)}
          </span>
        )}
      </span>
      {hover !== null && (
        <div className="pointer-events-none absolute top-full right-0 z-30 mt-1.5 rounded-lg border border-border bg-surface px-2.5 py-1.5 text-[11px] whitespace-nowrap shadow-xl">
          <span className="text-muted">Round {hover + 1} · </span>
          <span className="text-foreground">{labels[hover]}</span>
          <span className="text-muted"> · avg top-8 match </span>
          <span className="font-semibold text-foreground">{values[hover]}</span>
        </div>
      )}
    </div>
  );
}

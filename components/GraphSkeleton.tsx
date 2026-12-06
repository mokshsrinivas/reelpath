/** Placeholder network while the first round loads: a center node and a ring of pulsing nodes. */
export function GraphSkeleton() {
  const nodes = Array.from({ length: 10 }, (_, i) => {
    const a = (i / 10) * Math.PI * 2 - Math.PI / 2;
    const d = 130 + (i % 3) * 28;
    return { x: Math.cos(a) * d, y: Math.sin(a) * d, r: 22 - (i % 3) * 3, delay: i * 90 };
  });
  return (
    <div aria-hidden className="pointer-events-none absolute inset-0 grid place-items-center">
      <svg viewBox="-220 -220 440 440" className="size-[min(78vmin,30rem)]">
        {nodes.map((n, i) => (
          <line key={`l${i}`} x1={0} y1={0} x2={n.x} y2={n.y} stroke="var(--border)" strokeWidth={1.2} />
        ))}
        {nodes.map((n, i) => (
          <g key={i}>
            <circle cx={n.x} cy={n.y} r={n.r} fill="var(--surface-2)" className="animate-pulse" style={{ animationDelay: `${n.delay}ms` }} />
            <rect x={n.x - 20} y={n.y + n.r + 6} width={40} height={5} rx={2.5} fill="var(--surface-2)" className="animate-pulse" style={{ animationDelay: `${n.delay}ms` }} />
          </g>
        ))}
        <circle r={42} fill="var(--surface-2)" stroke="var(--accent)" strokeOpacity={0.45} strokeWidth={2} className="animate-pulse" />
      </svg>
    </div>
  );
}

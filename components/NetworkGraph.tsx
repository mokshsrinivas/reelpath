"use client";

import { forceCollide } from "d3-force";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import ForceGraph2D, {
  type ForceGraphMethods,
  type LinkObject,
  type NodeObject,
} from "react-force-graph-2d";
import { posterUrl } from "@/lib/images";
import { scoreColor } from "@/lib/score-color";
import type { MediaType, RoundResult, TitleKey } from "@/lib/types";

interface GNode {
  id: TitleKey;
  title: string;
  year: number | null;
  mediaType: MediaType;
  subtitle?: string;
  poster: string | null;
  /** A starting playlist's covers, drawn as a 2×2 mosaic (center only). */
  mosaic?: string[];
  score: number | null; // null for the center
  r: number;
  wildcard: boolean;
  reason?: string;
}
interface GLink {
  distance: number;
  score: number;
}
type N = NodeObject<GNode>;
type L = LinkObject<GNode, GLink>;

const CENTER_R = 38;

/** Bigger and closer = higher score. */
const radiusFor = (score: number) => 15 + (score / 100) * 11;
const distanceFor = (score: number) => 95 + (100 - score) * 1.7;

/* ---------- Poster image cache (shared across renders) ---------- */
const images = new Map<string, HTMLImageElement>();
function getImage(src: string): HTMLImageElement {
  let img = images.get(src);
  if (!img) {
    img = new Image();
    img.src = src;
    images.set(src, img);
  }
  return img;
}

const ENTER_MS = 550;
const LEAVE_MS = 650;
const easeInOut = (t: number) =>
  t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2;
const easeOut = (t: number) => 1 - (1 - t) ** 3;
const progress = (start: number, ms: number) =>
  Math.min(1, Math.max(0, (performance.now() - start) / ms));

function paintBody(
  node: N,
  ctx: CanvasRenderingContext2D,
  scale: number,
  {
    x,
    y,
    hovered,
    selected,
    r,
    isCenter,
    hideBadge,
  }: {
    x: number;
    y: number;
    hovered: boolean;
    selected: boolean;
    r: number;
    isCenter: boolean;
    hideBadge: boolean;
  },
) {
  // Glow for center / selected.
  if (isCenter || selected) {
    ctx.save();
    ctx.shadowColor = isCenter
      ? "rgba(139,124,255,0.55)"
      : "rgba(255,255,255,0.35)";
    ctx.shadowBlur = isCenter ? 30 : 18;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fillStyle = "#0f1117";
    ctx.fill();
    ctx.restore();
  }

  // Poster, clipped to a circle (2:3 poster cropped to its middle).
  ctx.save();
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.closePath();
  ctx.fillStyle = "#161924";
  ctx.fill();
  ctx.clip();
  const img = node.poster ? getImage(node.poster) : null;
  if (node.mosaic && node.mosaic.length > 1) {
    const tiles = [0, 1, 2, 3].map((i) => getImage(node.mosaic![i % node.mosaic!.length]));
    tiles.forEach((t, i) => {
      if (!t.complete || t.naturalWidth === 0) return;
      ctx.drawImage(t, x - r + (i % 2) * r, y - r + Math.floor(i / 2) * r, r, r);
    });
  } else if (img?.complete && img.naturalWidth > 0) {
    const w = r * 2;
    if (node.mediaType === "song") {
      // Album covers are square: fill the circle.
      ctx.drawImage(img, x - r, y - r, w, w);
    } else {
      const h = w * 1.5;
      ctx.drawImage(img, x - w / 2, y - h / 2 + r * 0.25, w, h);
    }
  }
  ctx.restore();

  // Ring.
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.lineWidth = (selected ? 3 : isCenter ? 2.5 : 1.5) / Math.sqrt(scale);
  ctx.strokeStyle = selected
    ? "#ffffff"
    : isCenter
      ? "#8b7cff"
      : node.wildcard
        ? "rgba(79,209,197,0.9)"
        : hovered
          ? "rgba(255,255,255,0.7)"
          : "rgba(255,255,255,0.18)";
  if (node.wildcard && !selected) {
    ctx.lineWidth = 2 / Math.sqrt(scale);
    ctx.setLineDash([5 / Math.sqrt(scale), 3.5 / Math.sqrt(scale)]);
  }
  ctx.stroke();
  ctx.setLineDash([]);

  // Score badge.
  if (node.score !== null && !hideBadge) {
    const bx = x + r * 0.74;
    const by = y - r * 0.74;
    const br = 8.5;
    ctx.beginPath();
    ctx.arc(bx, by, br, 0, Math.PI * 2);
    ctx.fillStyle = "#07080b";
    ctx.fill();
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = scoreColor(node.score);
    ctx.stroke();
    ctx.fillStyle = "#e8eaf2";
    ctx.font = "600 8px var(--font-geist-sans), system-ui, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(String(node.score), bx, by + 0.5);
  }

  // Title label (constant on-screen size; hidden when zoomed far out).
  if (scale > 0.55 || isCenter) {
    const fontPx = (isCenter ? 12.5 : 10.5) / scale;
    ctx.font = `${isCenter ? 600 : 500} ${fontPx}px var(--font-geist-sans), system-ui, sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "top";
    const label =
      node.title.length > 24 ? node.title.slice(0, 23) + "…" : node.title;
    ctx.fillStyle = isCenter
      ? "#e8eaf2"
      : hovered || selected
        ? "#e8eaf2"
        : "rgba(232,234,242,0.72)";
    ctx.fillText(label, x, y + r + 4 / scale);
  }
}

function escapeHtml(s: string): string {
  return s.replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ]!,
  );
}

export default function NetworkGraph({
  round,
  selectedKey,
  onSelect,
  dimmed = false,
  leavingTo = null,
}: {
  round: RoundResult;
  selectedKey: TitleKey | null;
  onSelect: (key: TitleKey | null) => void;
  /** Faded and inert (e.g. after jumping back, while the new round loads). */
  dimmed?: boolean;
  /** "Go deeper" was clicked: glide this node to the center and fade the rest. */
  leavingTo?: TitleKey | null;
}) {
  const fgRef = useRef<ForceGraphMethods<N, L> | undefined>(undefined);
  const wrapRef = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const hoverRef = useRef<TitleKey | null>(null);
  const fittedRef = useRef<string | null>(null);
  const enterRef = useRef(0);
  const leaveRef = useRef<{
    key: TitleKey;
    start: number;
    x: number;
    y: number;
  } | null>(null);

  // Track container size.
  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) =>
      setSize({ w: e.contentRect.width, h: e.contentRect.height }),
    );
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const data = useMemo(() => {
    const c = round.center;
    const center: N = {
      id: c.key,
      title: c.title,
      year: c.year,
      mediaType: c.mediaType,
      subtitle: c.subtitle,
      poster: posterUrl(c.posterPath, "w342"),
      ...(round.playlist ? { mosaic: round.playlist.flatMap((p) => posterUrl(p.posterPath, "w185") ?? []) } : {}),
      score: null,
      r: CENTER_R,
      wildcard: false,
      fx: 0,
      fy: 0,
    };
    const nodes: N[] = [center];
    const links: L[] = [];
    round.candidates.forEach((t, i) => {
      // Seed positions on a ring (by score) so the layout settles quickly and evenly.
      const angle = (i / round.candidates.length) * Math.PI * 2 - Math.PI / 2;
      const d = distanceFor(t.score);
      nodes.push({
        id: t.key,
        title: t.title,
        year: t.year,
        mediaType: t.mediaType,
        subtitle: t.subtitle,
        poster: posterUrl(t.posterPath, "w185"),
        score: t.score,
        r: radiusFor(t.score),
        wildcard: !!t.wildcard,
        reason: t.reason,
        x: Math.cos(angle) * d,
        y: Math.sin(angle) * d,
      });
      links.push({ source: c.key, target: t.key, distance: d, score: t.score });
    });
    return { nodes, links };
  }, [round]);

  // Entry animation clock (reset whenever a new round's data arrives).
  useEffect(() => {
    enterRef.current = performance.now();
  }, [data]);

  // Leave animation: remember where the picked node starts and pan to the center.
  useEffect(() => {
    if (!leavingTo) {
      leaveRef.current = null;
      return;
    }
    const node = data.nodes.find((n) => n.id === leavingTo);
    if (!node) return;
    leaveRef.current = {
      key: leavingTo,
      start: performance.now(),
      x: node.x ?? 0,
      y: node.y ?? 0,
    };
    fgRef.current?.centerAt(0, 0, LEAVE_MS);
  }, [leavingTo, data]);

  /** 0..1 opacity for a node (or a link to it) given the enter/leave animations. */
  const alphaFor = useCallback((id: TitleKey, isCenter: boolean) => {
    const enter = isCenter ? 1 : easeOut(progress(enterRef.current, ENTER_MS));
    const leave = leaveRef.current;
    if (!leave) return enter;
    if (id === leave.key) return 1;
    return enter * (1 - 0.92 * easeInOut(progress(leave.start, LEAVE_MS)));
  }, []);

  // Configure forces whenever the data changes.
  useEffect(() => {
    const fg = fgRef.current;
    if (!fg) return;
    const link = fg.d3Force("link") as unknown as {
      distance: (f: (l: L) => number) => { strength: (s: number) => void };
    };
    link?.distance((l) => l.distance).strength(0.8);
    const charge = fg.d3Force("charge") as unknown as {
      strength: (s: number) => void;
    };
    charge?.strength(-220);
    fg.d3Force("center", null);
    fg.d3Force("collide", forceCollide<N>((n) => n.r + 20) as never);
    fg.d3ReheatSimulation();
    // Nodes start on a ring near their final spots, so fit early instead of
    // waiting for the simulation to fully cool (slow in background tabs).
    const t = setTimeout(() => fgRef.current?.zoomToFit(400, 100), 700);
    return () => clearTimeout(t);
  }, [data, size.w]);

  const paintNode = useCallback(
    (node: N, ctx: CanvasRenderingContext2D, scale: number) => {
      // Entry "bloom": drawn position eases out from the center (a draw-time effect,
      // so it doesn't depend on the force simulation getting enough ticks).
      const bloom = node.score === null ? 1 : 0.3 + 0.7 * easeOut(progress(enterRef.current, ENTER_MS));
      const x = (node.x ?? 0) * bloom;
      const y = (node.y ?? 0) * bloom;
      const hovered = hoverRef.current === node.id;
      const selected = selectedKey === node.id;
      const r = node.r * (hovered ? 1.08 : 1);
      const isCenter = node.score === null;
      const leave = leaveRef.current;
      const alpha = alphaFor(node.id, isCenter);
      let grow = 1;
      if (leave && leave.key === node.id) {
        // Glide to the center (pinned), growing toward the center node's size.
        const p = easeInOut(progress(leave.start, LEAVE_MS));
        node.fx = leave.x * (1 - p);
        node.fy = leave.y * (1 - p);
        grow = 1 + (CENTER_R / node.r - 1) * p;
      }
      if (alpha <= 0.01) return;
      ctx.save();
      ctx.globalAlpha = alpha;
      paintBody(node, ctx, scale, {
        x,
        y,
        hovered,
        selected,
        r: r * grow,
        isCenter,
        hideBadge: grow > 1.05,
      });
      ctx.restore();
    },
    [selectedKey, alphaFor],
  );

  const paintPointer = useCallback(
    (node: N, color: string, ctx: CanvasRenderingContext2D) => {
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(node.x ?? 0, node.y ?? 0, node.r + 2, 0, Math.PI * 2);
      ctx.fill();
    },
    [],
  );

  const tooltip = useCallback((n: N) => {
    const meta = (n.mediaType === "song" ? [n.subtitle, n.year] : [n.year, n.mediaType === "tv" ? "TV" : "Movie"])
      .filter(Boolean)
      .join(" · ");
    const score =
      n.score === null
        ? `<div style="color:#8b7cff;font-size:11px;margin-top:2px">Current pick</div>`
        : `<div style="margin-top:4px;font-size:11px"><span style="color:${scoreColor(n.score)};font-weight:600">${n.score}</span><span style="color:#8a90a6"> / 100 match</span></div>`;
    const wild = n.wildcard
      ? `<div style="margin-top:4px;color:#4fd1c5;font-size:10px;letter-spacing:.08em;text-transform:uppercase">Wildcard · something a bit different</div>`
      : "";
    const reason = n.reason
      ? `<div style="margin-top:4px;color:#c9cce0;font-size:11px">${escapeHtml(n.reason)}</div>`
      : "";
    return `<div style="background:#0f1117f2;border:1px solid #23273a;border-radius:10px;padding:8px 10px;max-width:220px;font-family:var(--font-geist-sans),system-ui;box-shadow:0 10px 30px #0008">
      <div style="font-weight:600;font-size:13px;color:#e8eaf2">${escapeHtml(n.title)}</div>
      <div style="color:#8a90a6;font-size:11px">${escapeHtml(meta)}</div>${score}${wild}${reason}</div>`;
  }, []);

  return (
    <div
      ref={wrapRef}
      className={`absolute inset-0 transition-opacity duration-300 ${
        leavingTo
          ? "pointer-events-none"
          : dimmed
            ? "pointer-events-none opacity-30"
            : "opacity-100"
      }`}
    >
      {size.w > 0 && (
        <ForceGraph2D<GNode, GLink>
          ref={fgRef}
          width={size.w}
          height={size.h}
          graphData={data}
          backgroundColor="rgba(0,0,0,0)"
          nodeId="id"
          nodeLabel={tooltip}
          nodeCanvasObject={paintNode}
          nodePointerAreaPaint={paintPointer}
          linkColor={(l: L) => {
            const id = (
              typeof l.target === "object" ? (l.target as N).id : l.target
            ) as TitleKey;
            return `rgba(139,124,255,${(0.12 + ((l.score as number) / 100) * 0.3) * alphaFor(id, false)})`;
          }}
          linkWidth={(l: L) => 0.6 + ((l.score as number) / 100) * 1.6}
          autoPauseRedraw={false}
          cooldownTicks={120}
          cooldownTime={1800}
          d3VelocityDecay={0.35}
          minZoom={0.4}
          maxZoom={4}
          onEngineStop={() => {
            if (fittedRef.current !== round.pathSig) {
              fittedRef.current = round.pathSig;
              fgRef.current?.zoomToFit(500, 100);
            }
          }}
          onNodeHover={(n: N | null) => {
            hoverRef.current = n?.id ?? null;
            if (wrapRef.current)
              wrapRef.current.style.cursor = n ? "pointer" : "grab";
          }}
          onNodeClick={(n: N) => onSelect(n.id)}
          onBackgroundClick={() => onSelect(null)}
        />
      )}
    </div>
  );
}

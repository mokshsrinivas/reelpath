import { formatDuration, tempoWord } from "@/lib/songs";
import type { SongAnalysis, Title } from "@/lib/types";

/** What Gemini heard in the preview, plus Deezer facts and a link. */
export function SongDetails({ t, compact = false }: { t: Title; compact?: boolean }) {
  const s = t.song;
  if (!s) return null;
  const a = s.analysis;
  const facts = [s.album, t.year, formatDuration(s.durationSec), s.explicit ? "Explicit" : null].filter(Boolean);

  return (
    <div className="space-y-3">
      <p className="text-xs text-muted">{facts.join("  ·  ")}</p>
      {a ? (
        <>
          <p className={`leading-relaxed text-foreground/90 ${compact ? "text-sm" : "text-base"}`}>{a.evokes}</p>
          <Chips items={a.moods} tone="accent" />
          <SoundMeters a={a} />
          <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-xs">
            <dt className="text-muted">Tempo</dt>
            <dd>
              ~{a.tempoBpm} BPM, {tempoWord(a.tempoBpm)} · {a.key}
            </dd>
            <dt className="text-muted">Sounds</dt>
            <dd>{a.instruments.join(", ")}</dd>
            <dt className="text-muted">Vocals</dt>
            <dd>{a.vocals}</dd>
            <dt className="text-muted">Production</dt>
            <dd>{a.production}</dd>
            <dt className="text-muted">Genre</dt>
            <dd>{t.genres.join(", ") || "n/a"}</dd>
          </dl>
          <p className="text-[11px] text-muted/80">Notes from Gemini listening to the 30-second preview.</p>
        </>
      ) : (
        <p className="text-sm text-muted">
          Not listened to yet{s.hasPreview ? "" : " (Deezer has no preview for this song)"}, so it is matched on
          Deezer&rsquo;s similar-artist lists only.
        </p>
      )}
      {t.cast.length > 0 && <p className="text-xs text-muted">Featuring {t.cast.join(", ")}</p>}
      <a
        href={s.link}
        target="_blank"
        rel="noreferrer"
        className="inline-block text-[11px] text-muted underline-offset-2 hover:text-foreground hover:underline"
      >
        Full song on Deezer ↗
      </a>
    </div>
  );
}

function Chips({ items, tone }: { items: string[]; tone: "accent" | "plain" }) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {items.map((m) => (
        <span
          key={m}
          className={`rounded-full px-2.5 py-0.5 text-xs ${
            tone === "accent" ? "bg-accent/15 text-foreground/90" : "bg-surface-2 text-foreground/80"
          }`}
        >
          {m}
        </span>
      ))}
    </div>
  );
}

/** Energy / mood / groove / acoustic as small labeled meters. */
export function SoundMeters({ a }: { a: SongAnalysis }) {
  const rows: [string, number, string, string][] = [
    ["Energy", a.energy, "calm", "intense"],
    ["Mood", a.valence, "dark", "bright"],
    ["Groove", a.danceability, "still", "danceable"],
    ["Texture", a.acousticness, "electronic", "acoustic"],
  ];
  return (
    <div className="space-y-1.5 text-[11px] text-muted">
      {rows.map(([label, v, lo, hi]) => (
        <div key={label} className="flex items-center gap-2">
          <span className="w-14 shrink-0">{label}</span>
          <span className="w-16 shrink-0 text-right text-muted/70">{lo}</span>
          <span className="relative h-1 flex-1 rounded-full bg-surface-2">
            <span
              className="absolute top-1/2 size-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-accent-2 ring-2 ring-surface"
              style={{ left: `${Math.round(v * 100)}%` }}
            />
          </span>
          <span className="w-16 shrink-0 text-muted/70">{hi}</span>
        </div>
      ))}
    </div>
  );
}

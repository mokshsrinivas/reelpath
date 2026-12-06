import { logoUrl } from "@/lib/images";
import type { Title } from "@/lib/types";

/** Overview, genres, facts, people and streaming for one title. */
export function TitleDetails({ t, compact = false }: { t: Title; compact?: boolean }) {
  const facts = [
    t.runtime ? `${t.runtime} min${t.mediaType === "tv" ? " / ep" : ""}` : null,
    t.seasonCount ? `${t.seasonCount} season${t.seasonCount > 1 ? "s" : ""}` : null,
    t.voteCount ? `★ ${t.voteAverage.toFixed(1)} (${t.voteCount.toLocaleString()})` : null,
    t.originalLanguage ? t.originalLanguage.toUpperCase() : null,
  ].filter(Boolean);

  return (
    <div className="space-y-3">
      {t.tagline && !compact && <p className="text-sm italic text-muted">{t.tagline}</p>}
      <p className="text-sm leading-relaxed text-foreground/85">{t.overview}</p>
      <div className="flex flex-wrap gap-1.5">
        {t.genres.map((g) => (
          <span key={g} className="rounded-full bg-surface-2 px-2.5 py-0.5 text-xs text-foreground/80">
            {g}
          </span>
        ))}
      </div>
      <p className="text-xs text-muted">{facts.join("  ·  ")}</p>
      <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-xs">
        <dt className="text-muted">{t.mediaType === "movie" ? "Director" : "Created by"}</dt>
        <dd>{t.creators.join(", ") || "n/a"}</dd>
        <dt className="text-muted">Cast</dt>
        <dd>{t.cast.join(", ") || "n/a"}</dd>
      </dl>
      <Providers t={t} />
    </div>
  );
}

export function Providers({ t, large = false }: { t: Title; large?: boolean }) {
  const p = t.providers;
  const streaming = [...(p?.flatrate ?? []), ...(p?.free ?? []), ...(p?.ads ?? [])];
  const seen = new Set<number>();
  const unique = streaming.filter((x) => !seen.has(x.id) && seen.add(x.id));
  const size = large ? "size-12" : "size-8";
  const rentBuy = large ? dedupe([...(p?.rent ?? []), ...(p?.buy ?? [])]).filter((x) => !seen.has(x.id)) : [];

  return (
    <div>
      <div className="mb-1.5 text-xs text-muted">Streaming in {p?.region ?? "US"}</div>
      {unique.length ? (
        <div className="flex flex-wrap gap-2">
          {unique.map((x) => {
            const src = logoUrl(x.logoPath, "w92");
            return src ? (
              <img key={x.id} src={src} alt={x.name} title={x.name} className={`${size} rounded-lg ring-1 ring-white/10`} />
            ) : (
              <span key={x.id} className="text-xs">
                {x.name}
              </span>
            );
          })}
        </div>
      ) : (
        <p className="text-xs text-muted">
          Not on a subscription service right now
          {p?.rent.length || p?.buy.length ? " (available to rent or buy)" : ""}.
        </p>
      )}
      {rentBuy.length > 0 && (
        <div className="mt-3">
          <div className="mb-1.5 text-xs text-muted">Rent or buy</div>
          <div className="flex flex-wrap gap-2">
            {rentBuy.map((x) => {
              const src = logoUrl(x.logoPath, "w92");
              return src ? (
                <img key={x.id} src={src} alt={x.name} title={x.name} className="size-9 rounded-lg opacity-80 ring-1 ring-white/10" />
              ) : (
                <span key={x.id} className="text-xs">
                  {x.name}
                </span>
              );
            })}
          </div>
        </div>
      )}
      {p?.link && (
        <a href={p.link} target="_blank" rel="noreferrer" className="mt-1.5 inline-block text-[11px] text-muted underline-offset-2 hover:underline">
          All options via JustWatch ↗
        </a>
      )}
    </div>
  );
}

function dedupe<T extends { id: number }>(list: T[]): T[] {
  return [...new Map(list.map((x) => [x.id, x])).values()];
}

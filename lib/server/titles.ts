import "server-only";
import { kindOf, parseScreenKey, type Title, type TitleKey } from "../types";
import { getSongs } from "./songs";
import { getTitles } from "./tmdb";

/** Load titles of either kind (movies/TV from TMDB, songs from Deezer), in input order. */
export async function getAnyTitles(keys: TitleKey[]): Promise<Title[]> {
  const songIds = keys.filter((k) => kindOf(k) === "song").map((k) => Number(k.slice(5)));
  const screenRefs = keys.flatMap((k) => {
    const r = parseScreenKey(k);
    return r ? [r] : [];
  });
  const [songs, screen] = await Promise.all([
    songIds.length ? getSongs(songIds) : Promise.resolve([]),
    screenRefs.length ? getTitles(screenRefs) : Promise.resolve([]),
  ]);
  const byKey = new Map([...songs, ...screen].map((t) => [t.key, t]));
  const out = keys.map((k) => byKey.get(k));
  if (out.some((t) => !t)) throw new Error("Some titles could not be loaded.");
  return out as Title[];
}

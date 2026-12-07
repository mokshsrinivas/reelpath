"use client";

import { useEffect, useState } from "react";
import { useSession } from "@/lib/store";
import { useWatchlist } from "@/lib/watchlist";
import { Explorer } from "./Explorer";
import { IntentStep } from "./IntentStep";
import { NowPlaying } from "./Player";
import { Landing } from "./Landing";
import { WatchlistDrawer } from "./Watchlist";
import { WatchThis } from "./WatchThis";

export function App() {
  const [hydrated, setHydrated] = useState(false);

  // Restore the session (sessionStorage) and watchlist (localStorage) after mount,
  // so server and client render the same first frame.
  useEffect(() => {
    const unsub = useSession.persist.onFinishHydration(() => setHydrated(true));
    useSession.persist.rehydrate();
    useWatchlist.persist.rehydrate();
    return unsub;
  }, []);

  if (!hydrated) return <div className="flex-1" />;
  return (
    <>
      <Screen />
      <WatchlistDrawer />
      <NowPlaying />
    </>
  );
}

function Screen() {
  const pathLength = useSession((s) => s.path.length);
  const chosen = useSession((s) => s.chosen);
  const intentPending = useSession((s) => s.intentPending);

  if (chosen) {
    const s = useSession.getState();
    const path = s.path.filter((p) => p.key !== chosen.key);
    const summary = s.rounds[s.path.length - 1]?.summary;
    return (
      <WatchThis
        title={chosen}
        path={path}
        seedCount={Math.min(s.seedCount ?? 1, path.length)}
        intent={s.intent}
        summary={summary}
        onBack={s.unchoose}
        onRestart={s.reset}
      />
    );
  }
  if (pathLength > 0 && intentPending) return <IntentStep />;
  if (pathLength > 0) return <Explorer />;
  return <Landing onStart={useSession.getState().start} />;
}

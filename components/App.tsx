"use client";

import { useEffect, useState } from "react";
import { useSession } from "@/lib/store";
import { Explorer } from "./Explorer";
import { IntentStep } from "./IntentStep";
import { Landing } from "./Landing";
import { WatchThis } from "./WatchThis";

export function App() {
  const [hydrated, setHydrated] = useState(false);
  const pathLength = useSession((s) => s.path.length);
  const chosen = useSession((s) => s.chosen);
  const intentPending = useSession((s) => s.intentPending);

  // Restore the session from sessionStorage after mount (avoids hydration mismatch).
  useEffect(() => {
    const unsub = useSession.persist.onFinishHydration(() => setHydrated(true));
    useSession.persist.rehydrate();
    return unsub;
  }, []);

  if (!hydrated) return <div className="flex-1" />;
  if (chosen) {
    const s = useSession.getState();
    const path = s.path.filter((p) => p.key !== chosen.key);
    const summary = s.rounds[s.path.length - 1]?.summary;
    return (
      <WatchThis title={chosen} path={path} intent={s.intent} summary={summary} onBack={s.unchoose} onRestart={s.reset} />
    );
  }
  if (pathLength > 0 && intentPending) return <IntentStep />;
  if (pathLength > 0) return <Explorer />;
  return <Landing onStart={useSession.getState().start} />;
}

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
    return <WatchThis title={chosen} path={useSession.getState().path} onRestart={useSession.getState().reset} />;
  }
  if (pathLength > 0 && intentPending) return <IntentStep />;
  if (pathLength > 0) return <Explorer />;
  return <Landing onStart={useSession.getState().start} />;
}

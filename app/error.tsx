"use client"; // Error boundaries must be Client Components

import { useEffect } from "react";

/** Last-resort fallback for unexpected render errors (e.g. a corrupted saved session). */
export default function Error({ error, retry }: { error: unknown; retry: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <main className="grid flex-1 place-items-center p-6">
      <div className="max-w-sm rounded-2xl border border-border bg-surface p-6 text-center shadow-2xl">
        <p className="text-xs font-medium tracking-[0.25em] text-accent uppercase">Reelpath</p>
        <h1 className="mt-3 text-lg font-semibold">Something went wrong</h1>
        <p className="mt-1 text-sm text-muted">The page hit an unexpected error. You can retry, or start a fresh session.</p>
        <div className="mt-5 flex justify-center gap-2">
          <button type="button" onClick={() => retry()} className="rounded-lg bg-accent px-4 py-2 text-sm text-white hover:brightness-110">
            Try again
          </button>
          <button
            type="button"
            onClick={() => {
              sessionStorage.removeItem("reelpath-session");
              location.reload();
            }}
            className="rounded-lg bg-surface-2 px-4 py-2 text-sm hover:bg-border"
          >
            Start fresh
          </button>
        </div>
      </div>
    </main>
  );
}

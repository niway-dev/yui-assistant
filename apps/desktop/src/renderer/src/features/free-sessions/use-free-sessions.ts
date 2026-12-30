import { useEffect, useState } from "react";
import type { FreeSessionsView } from "@shared/types";

/** The free-sessions counts and next state, kept current from main's `free-sessions:changed` broadcast. `null` until the first read. */
export function useFreeSessions(): FreeSessionsView | null {
  const [view, setView] = useState<FreeSessionsView | null>(null);

  useEffect(() => {
    let cancelled = false;
    void window.api.freeSessions.get().then((next) => {
      if (!cancelled) setView(next);
    });
    const unsubscribe = window.api.freeSessions.onChanged(setView);
    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, []);

  return view;
}

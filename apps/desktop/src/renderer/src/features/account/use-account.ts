import { useEffect, useState } from "react";
import type { AccountSnapshot } from "@shared/types";

/** The Yui account snapshot, kept current from main's `account:changed` broadcast. `null` until the first read. */
export function useAccount(): AccountSnapshot | null {
  const [snapshot, setSnapshot] = useState<AccountSnapshot | null>(null);

  useEffect(() => {
    let cancelled = false;
    void window.api.account.get().then((next) => {
      if (!cancelled) setSnapshot(next);
    });
    const unsubscribe = window.api.account.onChanged(setSnapshot);
    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, []);

  return snapshot;
}

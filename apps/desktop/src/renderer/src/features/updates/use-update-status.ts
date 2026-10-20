import { useEffect, useState } from "react";
import type { UpdateStatus } from "@shared/types";

/** The auto-update status (ADR-0061): seeded from main, then live on every broadcast. */
export function useUpdateStatus(): UpdateStatus {
  const [status, setStatus] = useState<UpdateStatus>({ state: "idle" });
  useEffect(() => {
    let active = true;
    // Subscribe first, then seed — and let the seed only fill a still-idle state,
    // so a `ready` that lands before the seed resolves is never clobbered.
    const unsubscribe = window.api.updates.onStatus(setStatus);
    void window.api.updates.getStatus().then((seed) => {
      if (active) setStatus((previous) => (previous.state === "idle" ? seed : previous));
    });
    return () => {
      active = false;
      unsubscribe();
    };
  }, []);
  return status;
}

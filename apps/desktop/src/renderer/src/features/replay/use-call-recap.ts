import { useCallback, useEffect, useState } from "react";
import type { CallRecapView, FreeSessionsRefusal } from "@shared/types";

export interface CallRecapHandle {
  /** `undefined` while the first read is in flight. */
  view: CallRecapView | undefined;
  error: string | null;
  /** Set when the free-sessions policy refused the last manual Regenerate. */
  refusal: FreeSessionsRefusal | null;
  /** The version on screen; `null` follows the latest. */
  version: number | null;
  selectVersion: (version: number | null) => void;
  regenerate: () => Promise<void>;
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * One call's recap through `window.api.callRecap`: read on mount, re-read
 * when a run for this call starts or ends (`call-recap:started` /
 * `call-recap:finished`), and when the person picks another version.
 */
export function useCallRecap(sessionId: string): CallRecapHandle {
  const [view, setView] = useState<CallRecapView | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);
  const [refusal, setRefusal] = useState<FreeSessionsRefusal | null>(null);
  const [version, setVersion] = useState<number | null>(null);
  const [generation, setGeneration] = useState(0);
  const refresh = useCallback(() => setGeneration((n) => n + 1), []);

  useEffect(() => {
    let cancelled = false;
    const read =
      version === null
        ? window.api.callRecap.get(sessionId)
        : window.api.callRecap.get(sessionId, version);
    void read.then(
      (fetched) => {
        if (cancelled) return;
        setView(fetched);
        setError(null);
      },
      (failure: unknown) => {
        if (!cancelled) setError(messageOf(failure));
      },
    );
    return () => {
      cancelled = true;
    };
  }, [sessionId, version, generation]);

  useEffect(() => {
    const offStarted = window.api.callRecap.onStarted((changed) => {
      if (changed === sessionId) refresh();
    });
    const offFinished = window.api.callRecap.onFinished((payload) => {
      if (payload.sessionId !== sessionId) return;
      // A new version is what the person asked for: show it.
      if (payload.outcome.kind === "complete") setVersion(null);
      refresh();
    });
    return () => {
      offStarted();
      offFinished();
    };
  }, [sessionId, refresh]);

  const regenerate = useCallback(async () => {
    setError(null);
    setRefusal(null);
    try {
      const result = await window.api.callRecap.regenerate(sessionId);
      if (result.refused) setRefusal(result.refused);
    } catch (failure) {
      setError(messageOf(failure));
    }
    refresh();
  }, [sessionId, refresh]);

  return { view, error, refusal, version, selectVersion: setVersion, regenerate };
}

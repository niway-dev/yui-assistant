import { useCallback, useEffect, useState } from "react";
import type { CurrentSession, SessionDigestFinishedPayload } from "@shared/types";

export interface DigestStatusEvent {
  sessionId: string;
  /** `"started"` while a digest attempt is in flight; the terminal shape once `onDigestFinished` reports back. */
  state: "started" | SessionDigestFinishedPayload["outcome"]["kind"];
  detail?: SessionDigestFinishedPayload["outcome"];
}

export interface UseSessionResult {
  currentSession: CurrentSession | null;
  loading: boolean;
  /** The most recent digest status seen this window's lifetime, if any — a lightweight, honest "what just happened" indicator, not a durable history (the History view is that). */
  lastDigestStatus: DigestStatusEvent | null;
  start: (profileSlug: string) => Promise<void>;
  /** Resolves the instant the close IPC round-trips (real, not simulated) — the digest itself continues in the background; `lastDigestStatus` reports its progress. */
  close: () => Promise<void>;
  error: string | null;
}

/**
 * The session lifecycle hook (`docs/execution-plan.md` Phase 9): the
 * renderer's own live view of `window.api.session`. `start`/`close` are this
 * build's explicit session trigger — see `SessionControls`, the one
 * component that calls them, and `docs/progress.md`'s Phase 9 entry for the
 * full scope note (there is still no live-capture-driven lifecycle).
 */
export function useSession(): UseSessionResult {
  const [currentSession, setCurrentSession] = useState<CurrentSession | null>(null);
  const [loading, setLoading] = useState(true);
  const [lastDigestStatus, setLastDigestStatus] = useState<DigestStatusEvent | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    void window.api.session.getCurrent().then((session) => {
      if (!cancelled) {
        setCurrentSession(session);
        setLoading(false);
      }
    });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(
    () =>
      window.api.session.onDigestStarted((sessionId) => {
        setLastDigestStatus({ sessionId, state: "started" });
      }),
    [],
  );

  useEffect(
    () =>
      window.api.session.onDigestFinished(({ sessionId, outcome }) => {
        setLastDigestStatus({ sessionId, state: outcome.kind, detail: outcome });
      }),
    [],
  );

  const start = useCallback(async (profileSlug: string): Promise<void> => {
    setError(null);
    try {
      const { sessionId } = await window.api.session.start(profileSlug);
      setCurrentSession({ sessionId, profileSlug });
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
    }
  }, []);

  const close = useCallback(async (): Promise<void> => {
    setError(null);
    try {
      await window.api.session.close();
      setCurrentSession(null);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
    }
  }, []);

  return { currentSession, loading, lastDigestStatus, start, close, error };
}

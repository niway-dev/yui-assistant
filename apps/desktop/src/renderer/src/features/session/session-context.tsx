import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import type { ReactNode } from "react";
import type { CurrentSession, SessionDigestFinishedPayload, SessionSettings } from "@shared/types";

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
  /** `settings` omitted → main uses the global defaults (spec "Per-session settings versus defaults"). */
  start: (profileSlug: string, settings?: SessionSettings) => Promise<void>;
  /** Resolves the instant the close IPC round-trips (real, not simulated) — the digest itself continues in the background; `lastDigestStatus` reports its progress. */
  close: () => Promise<void>;
  error: string | null;
}

const SessionContext = createContext<UseSessionResult | null>(null);

/**
 * The session lifecycle (`docs/execution-plan.md` Phase 9), owned once for the
 * whole window.
 *
 * There is exactly one current session, so the renderer keeps exactly one copy
 * of it. Per-component state here would be a real defect, not just duplication:
 * `SessionControls`, `LiveThreadPanel` and `CapturePanel` all read this, and
 * with a copy each, starting a session from the controls would leave the
 * capture card offering its own Start/Stop and Ask disabled until something
 * remounted them (spec §8's "cannot stop the session's capture or start a
 * second one"). Main stays the source of truth — nothing here is simulated;
 * `start`/`close` are IPC round trips and the digest status arrives on main's
 * own broadcasts.
 *
 * `currentSession` also follows `window.api.session.onChanged` directly —
 * main broadcasts `session:changed` on every start/close (`session.ipc.ts`),
 * so a second window whose provider stays mounted while hidden (a later
 * task) picks up the session without a remount, purely off that broadcast.
 */
export function SessionProvider({ children }: { children: ReactNode }) {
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

  useEffect(() => window.api.session.onChanged(setCurrentSession), []);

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

  const start = useCallback(
    async (profileSlug: string, settings?: SessionSettings): Promise<void> => {
      setError(null);
      try {
        await window.api.session.start(profileSlug, settings);
        // Re-read rather than assembled locally: `start()` only returns the
        // new `sessionId`, and main is the one place that knows `startedAt`
        // and the resolved `settings` (spec "Per-session settings versus
        // defaults"). The `session:changed` broadcast above may already have
        // delivered this, but re-reading here keeps `start()`'s own caller
        // guaranteed up to date regardless of broadcast timing.
        setCurrentSession(await window.api.session.getCurrent());
      } catch (caught) {
        setError(caught instanceof Error ? caught.message : String(caught));
      }
    },
    [],
  );

  const close = useCallback(async (): Promise<void> => {
    setError(null);
    try {
      await window.api.session.close();
      setCurrentSession(null);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
    }
  }, []);

  const value = useMemo(
    () => ({ currentSession, loading, lastDigestStatus, start, close, error }),
    [currentSession, loading, lastDigestStatus, start, close, error],
  );

  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

/**
 * The renderer's live view of `window.api.session` — the same shape every
 * consumer has always seen, now backed by the one `SessionProvider` above
 * rather than by per-component state. `SessionControls` is still the only
 * component that calls `start`/`close`.
 */
export function useSession(): UseSessionResult {
  const ctx = useContext(SessionContext);
  if (!ctx) throw new Error("useSession must be used within <SessionProvider>");
  return ctx;
}

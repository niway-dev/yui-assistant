import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import type { ReactNode } from "react";
import type {
  ContinueSessionResult,
  CurrentSession,
  SessionDigestFinishedPayload,
  SessionSettings,
} from "@shared/types";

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
  /**
   * Opens the next part of a closed call (ADR-0083); the rail opens like a
   * Start. Answers main's result so the caller can say a refusal inline;
   * `null` when the round trip itself failed (`error` says why).
   */
  continueCall: (sessionId: string) => Promise<ContinueSessionResult | null>;
  error: string | null;
}

const SessionContext = createContext<UseSessionResult | null>(null);

/**
 * The session lifecycle (`docs/execution-plan.md` Phase 9), owned once for the
 * whole window.
 *
 * There is exactly one current session, so the renderer keeps exactly one copy
 * of it. Per-component state here would be a real defect, not just duplication:
 * within one window `HomePage`, `SessionSurface`, `Widget` and
 * `useSessionCapture` all read this, and with a copy each, starting a session
 * would leave some of them believing none is running until something remounted
 * them. Main stays the source of truth — nothing here is simulated;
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
        // No re-read here: `start()` only returns the new `sessionId`, and
        // main is the one place that knows `startedAt` and the resolved
        // `settings` (spec "Per-session settings versus defaults") — but
        // main also broadcasts `session:changed` from inside the handler,
        // before this IPC call resolves, and the subscription above sets
        // `currentSession`. A second re-fetch here would just be a race with
        // that broadcast for no benefit.
        await window.api.session.start(profileSlug, settings);
      } catch (caught) {
        setError(caught instanceof Error ? caught.message : String(caught));
      }
    },
    [],
  );

  const continueCall = useCallback(
    async (sessionId: string): Promise<ContinueSessionResult | null> => {
      setError(null);
      try {
        // Like `start`: main broadcasts `session:changed` before this resolves.
        return await window.api.session.continue(sessionId);
      } catch (caught) {
        setError(caught instanceof Error ? caught.message : String(caught));
        return null;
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
    () => ({ currentSession, loading, lastDigestStatus, start, close, continueCall, error }),
    [currentSession, loading, lastDigestStatus, start, close, continueCall, error],
  );

  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

/**
 * The renderer's live view of `window.api.session` — the same shape every
 * consumer has always seen, backed by the one `SessionProvider` above rather
 * than by per-component state. `HomePage` is the only caller of `start`, and
 * `useSessionCapture` (behind the widget's Stop) the only caller of `close`.
 */
export function useSession(): UseSessionResult {
  const ctx = useContext(SessionContext);
  if (!ctx) throw new Error("useSession must be used within <SessionProvider>");
  return ctx;
}

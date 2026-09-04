import { useCallback, useEffect, useState } from "react";
import type { SessionEvent, SessionSummary } from "@shared/types";

export interface UseSessionHistoryResult {
  sessions: SessionSummary[];
  loading: boolean;
  refresh: () => Promise<void>;
}

/** The History view's own list (`docs/execution-plan.md` Phase 9) — every stored session, newest first. */
export function useSessionHistory(): UseSessionHistoryResult {
  const [sessions, setSessions] = useState<SessionSummary[]>([]);
  const [loading, setLoading] = useState(true);

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      setSessions(await window.api.session.listHistory());
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  // A digest landing (or a manual retry finishing) can change what this
  // list shows (its status badge) — refreshing on every digest-finished
  // broadcast keeps the list honest without polling.
  useEffect(() => window.api.session.onDigestFinished(() => void refresh()), [refresh]);

  return { sessions, loading, refresh };
}

/**
 * One stored session's real events, fed into the exact same
 * `<ThreadView>`/`projectThread` the live view uses — this phase's own
 * "using the same projection as the live view" requirement, not a second
 * rendering path.
 */
export function useSessionEvents(sessionId: string | null): {
  events: SessionEvent[];
  loading: boolean;
} {
  const [events, setEvents] = useState<SessionEvent[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!sessionId) {
      setEvents([]);
      return;
    }
    let cancelled = false;
    setLoading(true);
    void window.api.session.getEvents(sessionId).then((fetched) => {
      if (!cancelled) {
        setEvents(fetched);
        setLoading(false);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [sessionId]);

  return { events, loading };
}

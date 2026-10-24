import { useCallback, useEffect, useState } from "react";
import type { SessionDigestState, SessionEvent, SessionSummary } from "@shared/types";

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

  // A digest starting or landing (including a manual or bulk retry) changes
  // what this list shows (its status badge: a retry flips "Waiting to
  // retry…" to "Summarizing…" the moment it begins, and to its outcome when
  // it lands) — refreshing on both broadcasts keeps the list honest without
  // polling.
  useEffect(() => window.api.session.onDigestStarted(() => void refresh()), [refresh]);
  useEffect(() => window.api.session.onDigestFinished(() => void refresh()), [refresh]);
  // Assigning calls to a thread, or deleting them, changes the list itself.
  useEffect(() => window.api.session.onHistoryChanged(() => void refresh()), [refresh]);
  // A call starting, continuing or ending changes its `endedAt` and parts,
  // which decide whether Continue is offered (ADR-0083).
  useEffect(() => window.api.session.onChanged(() => void refresh()), [refresh]);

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

/**
 * One stored call's own summary text (`sessions/<id>/digest.md`), refetched
 * whenever its digest status moves — a retry that lands flips the status to
 * `complete`, and the text appears without reopening the card.
 */
export function useSessionDigest(
  sessionId: string,
  status: SessionDigestState["status"],
): { text: string | null; loading: boolean } {
  const [text, setText] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    void window.api.session.getDigest(sessionId).then((fetched) => {
      if (!cancelled) {
        setText(fetched);
        setLoading(false);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [sessionId, status]);

  return { text, loading };
}

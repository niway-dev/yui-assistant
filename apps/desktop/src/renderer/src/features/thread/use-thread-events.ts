import { useEffect, useState } from "react";
import type { SessionEvent } from "@shared/types";

/**
 * The live event source `<ThreadView>` renders — seeds from whatever the
 * placeholder event log currently holds (`window.api.thread.getEvents`),
 * then appends exactly one event at a time as `thread:event-appended`
 * broadcasts arrive. This *is* "live arrival" for the real running app: the
 * same mechanism `thread-view.equivalence.test.tsx` exercises manually by
 * re-rendering `<ThreadView>` with a growing `events` array.
 *
 * A known, accepted race, not overlooked: if a broadcast arrives in the
 * narrow window between mount and the initial `getEvents()` resolving, the
 * seed could in principle overwrite it. This build has exactly one window
 * and one producer of events (the manual-screenshot shortcut/button), so the
 * window is vanishingly small in practice; a future phase with a real,
 * continuous live pipeline should revisit this before that becomes a real
 * gap — same "accepted, not overlooked" discipline the
 * Phase 6 entry (https://github.com/csdev19/invisible-assistant/blob/f1b179aa46f89f0cd79d9130a8aebabaea537553/docs/progress.md#phase-6--profiles-and-the-payload-contract) already used for the revision-fingerprint mechanism's own
 * optimistic-concurrency race.
 *
 * `sessionKey` (Phase 9: the current session's id, or `null`) re-seeds and
 * clears the visible thread whenever it changes — a session boundary starts
 * the thread fresh, the same way `window.api.thread.getEvents()` itself now
 * reflects whatever session is current (`SessionManager.eventLog`).
 */
export function useThreadEvents(sessionKey?: string | null): SessionEvent[] {
  const [events, setEvents] = useState<SessionEvent[]>([]);

  useEffect(() => {
    let cancelled = false;
    setEvents([]); // a session boundary (start, close, or neither yet) starts the visible thread fresh

    void window.api.thread.getEvents().then((seeded) => {
      if (!cancelled) setEvents(seeded);
    });

    const unsubscribe = window.api.thread.onEventAppended((event) => {
      setEvents((previous) => [...previous, event]);
    });

    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, [sessionKey]);

  return events;
}

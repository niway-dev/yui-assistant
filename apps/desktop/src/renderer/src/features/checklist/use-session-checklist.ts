import { useEffect, useMemo, useRef, useState } from "react";
import type { ChecklistItem } from "@shared/types";

export interface SessionChecklist {
  items: { id: string; text: string; done: boolean; source: "profile" | "session" }[];
  done: number;
  total: number;
}

/**
 * The live session's checklist, as this window sees it.
 *
 * Main owns the list. This reads it once and then follows `checklist:changed`,
 * so the panel's tab badge, its Checklist view and the widget's count all
 * move together whichever window made the change. `null` with no session, and
 * until the first answer arrives.
 *
 * The seed is dropped if a broadcast has already landed for this session:
 * `get` is an IPC round trip, and a tick that lands inside it would otherwise
 * be overwritten by the older answer. A broadcast for another session (one
 * that just closed) is ignored.
 */
export function useSessionChecklist(sessionId: string | null): SessionChecklist | null {
  const [state, setState] = useState<{ sessionId: string; items: ChecklistItem[] } | null>(null);
  const broadcastSeen = useRef(false);

  useEffect(() => {
    broadcastSeen.current = false;
    if (!sessionId) {
      setState(null);
      return;
    }
    let cancelled = false;
    const unsubscribe = window.api.checklist.onChanged((snapshot) => {
      if (snapshot.sessionId !== sessionId) return;
      broadcastSeen.current = true;
      setState({ sessionId, items: snapshot.items });
    });
    void window.api.checklist
      .get(sessionId)
      .then((snapshot) => {
        if (cancelled || broadcastSeen.current) return;
        setState(snapshot ? { sessionId, items: snapshot.items } : null);
      })
      .catch(() => {
        // A read that fails leaves the list unknown rather than empty.
      });
    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, [sessionId]);

  return useMemo(() => {
    if (!sessionId || !state || state.sessionId !== sessionId) return null;
    return {
      items: state.items,
      done: state.items.filter((item) => item.done).length,
      total: state.items.length,
    };
  }, [sessionId, state]);
}

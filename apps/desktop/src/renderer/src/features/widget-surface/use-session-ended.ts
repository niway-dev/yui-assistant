import { useEffect, useRef, useState } from "react";
import { SESSION_ENDED_CARD_MS } from "@shared/types";

/**
 * The "Session ended" card's state: `{ elapsed }` for a few seconds after a
 * session that was running here closes, `null` otherwise.
 *
 * It follows the session going away, whoever closed it (the rail's End, the
 * tray, another window), not the End button. The elapsed reading is the last
 * one rendered while a session existed: the live timer resets to zero the
 * moment the session is gone. A new session cancels the card at once; main
 * keeps the widget window up for the same `SESSION_ENDED_CARD_MS`, and not
 * longer, so the card is never shown in a window that is already hidden.
 *
 * A session already gone when the window mounts does not count: the card is
 * for a call that ended in front of the person.
 */
export function useSessionEnded(
  sessionId: string | null,
  elapsed: string,
): { elapsed: string } | null {
  const [ended, setEnded] = useState<{ elapsed: string } | null>(null);
  const lastElapsedRef = useRef(elapsed);
  const hadSessionRef = useRef(false);
  // Read only while a session exists; see the doc comment.
  if (sessionId !== null) lastElapsedRef.current = elapsed;

  useEffect(() => {
    if (sessionId !== null) {
      hadSessionRef.current = true;
      setEnded(null);
      return;
    }
    if (!hadSessionRef.current) return;
    hadSessionRef.current = false;
    setEnded({ elapsed: lastElapsedRef.current });
    const timer = setTimeout(() => setEnded(null), SESSION_ENDED_CARD_MS);
    return () => clearTimeout(timer);
  }, [sessionId]);

  return ended;
}

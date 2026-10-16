import { useEffect, useRef, useState } from "react";
import type { SessionStatusKind } from "./session-status";

/**
 * How long Yui stays on a working state once she shows it. Transcribing a
 * phrase takes about half a second, so the live status blinked "working" and
 * back before anyone could see it; held, the face finishes a full bob.
 */
export const STATUS_HOLD_MS = 1600;

/** The states that are Yui doing something, and flicker if shown as they come and go. */
const WORKING: ReadonlySet<SessionStatusKind> = new Set(["transcribing", "thinking", "saving"]);

/**
 * The status to show: the live one, except that leaving a working state for
 * a calm one (`listening`, `ready`, …) waits until the working state has been
 * on screen for `STATUS_HOLD_MS`. Anything that is not a calm state — a
 * failure, health going down, another working state — shows at once.
 */
export function useHeldStatusKind(
  live: SessionStatusKind,
  holdMs = STATUS_HOLD_MS,
): SessionStatusKind {
  const [shown, setShown] = useState(live);
  const shownSince = useRef(Date.now());

  useEffect(() => {
    if (live === shown) return;
    const show = (): void => {
      shownSince.current = Date.now();
      setShown(live);
    };
    const leavingWork = WORKING.has(shown) && !WORKING.has(live) && isCalm(live);
    if (!leavingWork) {
      show();
      return;
    }
    const wait = holdMs - (Date.now() - shownSince.current);
    if (wait <= 0) {
      show();
      return;
    }
    const timer = setTimeout(show, wait);
    return () => clearTimeout(timer);
  }, [live, shown, holdMs]);

  return shown;
}

/** States that only say "nothing is wrong": safe to show a moment late. */
function isCalm(kind: SessionStatusKind): boolean {
  return kind === "listening" || kind === "ready" || kind === "degraded";
}

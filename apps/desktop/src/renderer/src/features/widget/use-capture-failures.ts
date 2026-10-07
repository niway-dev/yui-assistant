import { useEffect, useState } from "react";
import type { CaptureFailure } from "@shared/types";

/**
 * The widget window's own read of "is audio capture down right now", for
 * Yui's status dot (spec "Yui becomes the session's status indicator").
 *
 * Reads main's transient `capture:failure-changed` broadcast
 * (`transcription.ipc.ts`), which fires once when a channel fails and once
 * more — empty — when capture recovers. It is derived from the capture
 * owner's own reports, so this hook works in any window, including one
 * that holds no capture rigs of its own.
 *
 * Deliberately not read off `useCapture().errors`: that is the engine's
 * per-attempt view and belongs to the meters; this is the session's view,
 * and a session can only be told "capture is back" by the same source that
 * told it "capture failed". An event for another session is ignored, and
 * the list resets whenever `sessionId` changes — a failure left over from
 * the previous session is not a fact about this one.
 */
export function useCaptureFailures(sessionId: string | null): CaptureFailure[] {
  const [failures, setFailures] = useState<CaptureFailure[]>([]);

  useEffect(() => {
    setFailures([]);
    if (!sessionId) return undefined;
    return window.api.capture.onFailureChanged((event) => {
      if (event.sessionId !== sessionId) return;
      setFailures(event.failures);
    });
  }, [sessionId]);

  return failures;
}

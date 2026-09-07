import { useEffect } from "react";
import { captureEngine } from "@renderer/features/capture/capture-engine";

/**
 * Answers main's Ask-cutoff requests for this window (spec §7).
 *
 * The Ask composer lives in the panel window, which holds no capture rigs, so
 * the freeze has to happen here — this is the very same `markCutoff()` an Ask
 * activated in this window would have taken, taken at the instant main asked
 * for it. Main only ever sends the request to this window's `webContents`
 * (`main/ipc/ask-cutoff.ipc.ts`), so this hook belongs to the widget's surface
 * and to nothing else, exactly like `useSessionCapture`.
 *
 * It answers for the whole time it is mounted, and answers `null` whenever the
 * engine holds no run. That distinction is the point: a mounted widget that is
 * not capturing — paused, or an acquisition that failed — is an ordinary state
 * with a definite answer, and Pause is a control a person uses mid-call, so an
 * Ask made while paused must not wait on anything. Only a window that is gone
 * or wedged leaves the question genuinely unknown, and main's deadline is
 * there for that alone.
 *
 * `null` and a real cutoff mean different things downstream and both are
 * honest: `null` skips the barrier (there is no captured audio to wait for),
 * a cutoff arms it. What this must never do is invent a cutoff for a run it
 * does not have — `markCutoff()` off idle rigs would name frame `-1` on every
 * channel and read like a real freeze.
 */
export function useCutoffRequests(): void {
  useEffect(
    () =>
      window.api.ask.onCutoffRequest(({ requestId }) => {
        const cutoff = captureEngine.getSnapshot().isRunning ? captureEngine.markCutoff() : null;
        // Main is blocked on this `requestId` until its deadline. A reply that
        // fails is nothing this window can act on, and must not be allowed to
        // reach the capture path as an unhandled rejection.
        void window.api.ask.provideCutoff({ requestId, cutoff }).catch(() => {});
      }),
    [],
  );
}

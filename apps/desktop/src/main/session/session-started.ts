/**
 * Session-start ordering (Telemetry gate 4, spec §6.2): the confidential
 * tracker must learn about a new session before any other start hook runs.
 * Calling it first, synchronously, guarantees a later hook that throws
 * (transcription failing to start, the router throwing) can never leave the
 * tracker without knowing a session exists — it has already flipped to its
 * fail-closed "active" state by the time anything else runs.
 *
 * Extracted out of `index.ts` (an Electron entry point with no unit-test
 * seam of its own) so this ordering has a small, pure, directly testable
 * home.
 */
export interface SessionStartedDeps {
  /** Fire-and-forget: `index.ts` wires this to `confidentialSessionTracker.onSessionStarted`. */
  notifyConfidentialTracker: (profileSlug: string) => void;
  getProfileSlug: () => string;
  startTranscription: (sessionId: string) => void;
  notifyRouter: () => void;
}

export function handleSessionStarted(deps: SessionStartedDeps, sessionId: string): void {
  deps.notifyConfidentialTracker(deps.getProfileSlug());
  deps.startTranscription(sessionId);
  deps.notifyRouter();
}

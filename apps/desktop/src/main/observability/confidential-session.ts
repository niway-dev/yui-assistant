/**
 * Gate 4 of the telemetry contract (spec 2026-09-12 §6.2, plan
 * `2026-09-12-observability-block-b.md` Task 3): no event may reach PostHog
 * while a session is running for a confidential profile.
 *
 * The profile's `confidential` flag is read exactly once, when the session
 * starts, and held until it closes — the profile editor is locked while a
 * session runs (D30), so a running session's profile cannot become
 * confidential mid-session; reading it once is exact, not an approximation.
 *
 * The gate fails closed: `isActive()` reports `true` — telemetry stays
 * blocked — for the whole time the read is in flight, and forever after a
 * read that rejects. An unreadable profile is not evidence that it is safe
 * to send.
 */
export interface ConfidentialSessionTracker {
  onSessionStarted(profileSlug: string): Promise<void>;
  onSessionClosed(): void;
  isActive(): boolean;
}

export function createConfidentialSessionTracker(
  readConfidential: (profileSlug: string) => Promise<boolean>,
): ConfidentialSessionTracker {
  let active = false;
  // Bumped by every start and every close, so a read that resolves after its
  // own session has already been superseded (closed, or a new one started)
  // can never stomp on state that belongs to a later session.
  let generation = 0;

  return {
    async onSessionStarted(profileSlug: string): Promise<void> {
      const startedAsOf = ++generation;
      // Fail closed the instant a session starts, before the read has even
      // begun — the safe default for the gap between "a session exists" and
      // "we know whether it is confidential."
      active = true;
      try {
        const confidential = await readConfidential(profileSlug);
        if (startedAsOf === generation) active = confidential;
      } catch {
        // Read failed: stay active (fail closed). Nothing to do beyond not
        // clobbering a newer session's state.
      }
    },
    onSessionClosed(): void {
      generation++;
      active = false;
    },
    isActive(): boolean {
      return active;
    },
  };
}

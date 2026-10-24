import { useEffect, useState } from "react";
import { callAudioMs, canSuggestContinue, type SessionSummary } from "@shared/types";

/** How often the "Ended 14 min ago" line and the 2 h window are re-read while Home is open. */
export const SUGGESTION_TICK_MS = 60_000;

/** The most recently ended call, of any profile: the only one Home offers to continue. */
export function lastEndedCall(sessions: readonly SessionSummary[]): SessionSummary | null {
  let latest: SessionSummary | null = null;
  for (const session of sessions) {
    if (session.endedAt === null) continue;
    if (!latest || session.endedAt > (latest.endedAt ?? 0)) latest = session;
  }
  return latest;
}

export interface ContinueSuggestion {
  call: SessionSummary;
  /** Whole minutes since the call ended, at least 1. */
  minutesAgo: number;
}

/**
 * Home's "Continue Acme renewal? Ended 14 min ago" (ADR-0083): the last call
 * that ended, when it ended within the 2 h window and every limit still
 * allows continuing it (`canSuggestContinue`, the same rule main enforces).
 * `null` while a call is running, when there is none, or once it is too late.
 */
export function useContinueSuggestion(
  sessions: readonly SessionSummary[],
  sessionActive: boolean,
): ContinueSuggestion | null {
  const call = sessionActive ? null : lastEndedCall(sessions);
  const sessionId = call?.sessionId ?? null;
  const [audio, setAudio] = useState<{ sessionId: string; ms: number } | null>(null);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (!sessionId) return;
    let cancelled = false;
    void window.api.callAudio.getManifest(sessionId).then(
      (manifest) => {
        if (!cancelled) setAudio({ sessionId, ms: callAudioMs(manifest) });
      },
      () => {
        if (!cancelled) setAudio({ sessionId, ms: 0 });
      },
    );
    return () => {
      cancelled = true;
    };
  }, [sessionId]);

  useEffect(() => {
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), SUGGESTION_TICK_MS);
    return () => clearInterval(timer);
  }, [sessionId]);

  // Not offered until the call's recorded audio is known: main would refuse past 8 h.
  if (!call || call.endedAt === null || audio?.sessionId !== call.sessionId) return null;
  if (!canSuggestContinue(call, now, audio.ms)) return null;
  return { call, minutesAgo: Math.max(1, Math.round((now - call.endedAt) / 60_000)) };
}

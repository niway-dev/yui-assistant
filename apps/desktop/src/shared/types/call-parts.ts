/**
 * A call continues in parts (ADR-0083, spec
 * `docs/specs/2026-10-24-call-audio-replay-and-recaps.md` "Sessions: pause,
 * end and resume"). A call is one session folder; each resume opens a new
 * part inside it (`SessionMetadata.parts`, `sessionParts`), and the event log
 * gets a `part` event where it begins.
 *
 * The limits below are initial values the spec expects to tune with usage;
 * they are constants, not settings. Main enforces them on `session:continue`;
 * the renderer reads the same helpers only to decide which button to offer.
 */
import { sessionParts, type SessionPart } from "@invisible-assistant/overlay-core/session-context";
import type { CallAudioManifest } from "./call-audio";

export { sessionParts };
export type { SessionPart };
export type { PartEndReason } from "@invisible-assistant/overlay-core/session-context";

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;

/** Home suggests continuing the last call when it ended this recently. */
export const CONTINUE_SUGGEST_WINDOW_MS = 2 * HOUR_MS;
/** History's "Continue call" stays offered this long after the call's last end. */
export const CONTINUE_MANUAL_WINDOW_MS = 24 * HOUR_MS;
/** A call that was resumed this many times is no longer one conversation. */
export const MAX_PARTS = 10;
/** Recorded audio per call, across its parts (≈ 230 MB at 32 kbps). */
export const MAX_CALL_AUDIO_MS = 8 * HOUR_MS;
/** A part closes by itself when the Mac slept longer than this. */
export const AUTO_CLOSE_SLEEP_MS = 30 * MINUTE_MS;
/** A part closes by itself when it has been open this long. */
export const AUTO_CLOSE_PART_MS = 8 * HOUR_MS;

/** What a call needs for the continue rules: its timestamps and its parts. */
export interface ContinuableCall {
  startedAt: number;
  endedAt: number | null;
  parts?: readonly SessionPart[];
}

/**
 * Why a call cannot continue. `open`: it has not ended. `window-passed`: its
 * last end is more than {@link CONTINUE_MANUAL_WINDOW_MS} ago. `max-parts` /
 * `max-audio`: a limit above. `another-active`: a different call is running.
 * `not-found`: no such call.
 */
export const CONTINUE_REFUSALS = [
  "open",
  "window-passed",
  "max-parts",
  "max-audio",
  "another-active",
  "not-found",
] as const;
export type ContinueRefusal = (typeof CONTINUE_REFUSALS)[number];

/** What `session:continue` answers: the call now running, or why it did not continue. */
export type ContinueSessionResult =
  | { ok: true; sessionId: string }
  | { ok: false; reason: ContinueRefusal };

/**
 * The call's own reason it cannot continue at `now`, or `null` when it can.
 * Whether another call is running is the caller's to check.
 */
export function continueRefusal(
  call: ContinuableCall,
  now: number,
  audioMs: number,
): ContinueRefusal | null {
  if (call.endedAt === null) return "open";
  if (now - call.endedAt > CONTINUE_MANUAL_WINDOW_MS) return "window-passed";
  if (sessionParts(call).length >= MAX_PARTS) return "max-parts";
  if (audioMs >= MAX_CALL_AUDIO_MS) return "max-audio";
  return null;
}

/** History's "Continue call": inside the 24 h window and within every limit. */
export function canContinue(call: ContinuableCall, now: number, audioMs: number): boolean {
  return continueRefusal(call, now, audioMs) === null;
}

/** Home's suggestion: everything {@link canContinue} asks, and ended within 2 h. */
export function canSuggestContinue(call: ContinuableCall, now: number, audioMs: number): boolean {
  return (
    canContinue(call, now, audioMs) &&
    call.endedAt !== null &&
    now - call.endedAt <= CONTINUE_SUGGEST_WINDOW_MS
  );
}

/** Recorded audio across every part of a manifest, in ms; 0 with none. */
export function callAudioMs(manifest: CallAudioManifest | null): number {
  if (!manifest || manifest.status === "deleted") return 0;
  return manifest.parts.reduce((total, part) => total + (part.durationMs ?? 0), 0);
}

/**
 * Which part an epoch-ms instant `t` falls in, and how far into it: the last
 * part that started at or before `t` (the first part for anything earlier).
 * `offsetMs` is `t − part.startedAt`, never negative. `parts` must be in
 * index order; an empty list reads as part 0 starting at `t`.
 */
export function partAt(
  parts: readonly Pick<SessionPart, "index" | "startedAt">[],
  t: number,
): { index: number; offsetMs: number } {
  let found = parts[0];
  for (const part of parts) {
    if (part.startedAt <= t) found = part;
    else break;
  }
  if (!found) return { index: 0, offsetMs: 0 };
  return { index: found.index, offsetMs: Math.max(0, t - found.startedAt) };
}

/**
 * How long the call was actually running: the sum of its parts, the open one
 * counted up to `now`. The time between parts is not part of the call.
 */
export function callDurationMs(call: ContinuableCall, now: number = Date.now()): number {
  return sessionParts(call).reduce(
    (total, part) => total + Math.max(0, (part.endedAt ?? now) - part.startedAt),
    0,
  );
}

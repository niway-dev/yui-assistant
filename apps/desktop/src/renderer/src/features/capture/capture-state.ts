import type { CaptureChannelState, PermissionState } from "@shared/types";

/**
 * The one place `mic`/`system` channel status is computed — called for both
 * channels, on every platform, so the reporting is consistent by
 * construction rather than by two independently-written code paths that can
 * drift (`docs/execution-plan.md` Phase 4: "this was inconsistent in the old
 * implementation and is a known defect to fix, not reproduce").
 *
 * Pure and independent of a live `MediaStream` on purpose — it takes the
 * *outcome* of a permission check and an acquisition attempt as booleans/
 * enums, never a stream object itself, so this can be unit-tested with
 * synthetic inputs and reused unchanged regardless of which acquisition path
 * a channel actually used (renderer `getUserMedia` for the microphone, the
 * legacy `chromeMediaSource` constraints or `getDisplayMedia` for system
 * audio — see `mic-capture.ts`/`system-audio-capture.ts`).
 *
 * Priority, deliberately in this order:
 *  1. `supported` — a channel with no implementation on this platform at all
 *     (system audio on Linux, `system-audio-strategy.ts`'s `"unavailable"`)
 *     can never read `active`, regardless of what permission or preference
 *     say. Checked first because nothing below it can override "impossible."
 *  2. `permission === "denied"` — "a denied microphone must not make the UI
 *     claim that it is recording the microphone" (`09-reimplementation-reference.md`
 *     §2), extended to every channel.
 *  3. `requested && acquired` — a real, live track exists right now: `active`.
 *  4. Otherwise `available` — nothing is blocking the channel, but it is not
 *     currently captured (excluded by the audio-mode preference, or capture
 *     simply hasn't started yet). Renders distinctly from `active` in the
 *     meter (`meter.tsx`) — never identical to a captured-but-silent channel.
 */
/**
 * Whether a failed acquisition was the OS/browser *refusing* the channel, as
 * opposed to any other failure (no device, hardware busy, a bug). The spec'd
 * `DOMException` name for a refused `getUserMedia`/`getDisplayMedia` is
 * `NotAllowedError` on every platform; matched by name rather than
 * `instanceof DOMException` so it holds across realms (jsdom in tests, the
 * real renderer in Electron) — see `use-capture.ts` for why this matters:
 * the attempt, not the pre-check, is what marks a channel `denied`
 * (ADR-0011).
 */
export function isPermissionRefusal(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    (error as { name?: unknown }).name === "NotAllowedError"
  );
}

/**
 * The human-readable message of an acquisition failure — `message` when the
 * thrown value carries one (an `Error` *or* a `DOMException`, which is not
 * `instanceof Error` in every realm), `String(error)` otherwise. Never
 * fabricates: the text shown is exactly what the platform said.
 */
export function describeAcquisitionError(error: unknown): string {
  if (typeof error === "object" && error !== null) {
    const message = (error as { message?: unknown }).message;
    if (typeof message === "string" && message.length > 0) return message;
  }
  return String(error);
}

export function computeCaptureChannelState(input: {
  supported: boolean;
  permission: PermissionState;
  requested: boolean;
  acquired: boolean;
}): CaptureChannelState {
  if (!input.supported) return "unavailable";
  if (input.permission === "denied") return "denied";
  if (input.requested && input.acquired) return "active";
  return "available";
}

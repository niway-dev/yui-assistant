/**
 * Pure time math for the replay engine: where the playhead is, when a loop
 * wraps, when playback has ended, and where decoding starts after a seek.
 * Every value is `sessionMs` unless the name says otherwise.
 */

import { CALL_AUDIO_FRAME_MS } from "@shared/types/call-audio";

/** Opus needs this much audio decoded before the target for the decoder to converge. */
export const OPUS_PREROLL_MS = 80;

export function clampPositionMs(positionMs: number, durationMs: number): number {
  if (!Number.isFinite(positionMs)) return 0;
  return Math.min(Math.max(positionMs, 0), Math.max(durationMs, 0));
}

export interface PlaybackAnchor {
  /** `AudioContext.currentTime` (seconds) at which `anchorMs` plays. */
  anchorCtx: number;
  /** `sessionMs` that plays at `anchorCtx`. */
  anchorMs: number;
  rate: number;
}

/**
 * The playhead while playing, read from the audio clock. Before the anchor
 * (the short start lead) the playhead holds at `anchorMs`.
 */
export function derivePositionMs(
  anchor: PlaybackAnchor,
  ctxNow: number,
  durationMs: number,
): number {
  const elapsedS = Math.max(0, ctxNow - anchor.anchorCtx);
  return clampPositionMs(anchor.anchorMs + elapsedS * 1000 * anchor.rate, durationMs);
}

/** `AudioContext` time (seconds) at which `sessionMs` plays under `anchor`. */
export function ctxTimeForMs(anchor: PlaybackAnchor, ms: number): number {
  return anchor.anchorCtx + (ms - anchor.anchorMs) / 1000 / anchor.rate;
}

/** The position to jump back to when a loop wraps, or `null` when it does not. */
export function loopWrapTarget(positionMs: number, loop: [number, number] | null): number | null {
  if (loop === null) return null;
  const [start, end] = loop;
  if (end <= start) return null;
  return positionMs >= end ? start : null;
}

/** `true` once the playhead has reached the end of the part. */
export function hasEnded(positionMs: number, durationMs: number): boolean {
  return durationMs > 0 && positionMs >= durationMs;
}

/**
 * Where to ask the decoder to start for a seek to `targetMs`: `OPUS_PREROLL_MS`
 * earlier, rounded down to the recorder's 20 ms frame grid, never negative.
 * The decoder then rounds this down again to its nearest key packet.
 */
export function prerollStartMs(targetMs: number, frameMs: number = CALL_AUDIO_FRAME_MS): number {
  const start = Math.max(0, targetMs - OPUS_PREROLL_MS);
  return Math.floor(start / frameMs) * frameMs;
}

/** Normalises a loop range: ordered, clamped to the part, `null` when empty. */
export function normaliseLoop(
  range: [number, number] | null,
  durationMs: number,
): [number, number] | null {
  if (range === null) return null;
  const a = clampPositionMs(Math.min(range[0], range[1]), durationMs);
  const b = clampPositionMs(Math.max(range[0], range[1]), durationMs);
  return b > a ? [a, b] : null;
}

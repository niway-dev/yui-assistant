/**
 * Pure scheduling math: when an `AudioBufferSourceNode` for a decoded block
 * starts, from which offset, for how long, and whether a lane needs more
 * decoded audio. Both lanes share one anchor, so they stay sample-aligned on
 * the one `AudioContext` clock.
 */

import { ctxTimeForMs, type PlaybackAnchor } from "./timeline";

/** Target length of one decoded block. */
export const BLOCK_MS = 1_000;
/** How far past the playhead each lane keeps decoded (and scheduled) audio. */
export const LOOKAHEAD_MS = 3_000;
/** Lead between a play/seek command and the first scheduled sample, so nothing starts in the past. */
export const START_LEAD_S = 0.02;

export interface BlockSpan {
  startMs: number;
  durationMs: number;
}

export interface BlockStart {
  /** `AudioContext` time, seconds. */
  when: number;
  /** Offset into the buffer, buffer seconds (unaffected by `playbackRate`). */
  offsetS: number;
  /** How much of the buffer to play, buffer seconds; `null` = to its end. */
  durationS: number | null;
}

export function blockEndMs(block: BlockSpan): number {
  return block.startMs + block.durationMs;
}

/**
 * How to start `block` under `anchor`. A block that began before the anchor
 * (decode pre-roll, or a resume mid-block) starts at the anchor with an
 * offset; a block that is already late against `ctxNow` skips the part that
 * should have played. `stopAtMs` (a loop end or the part's end) trims the
 * tail. Returns `null` when nothing of the block is left to play.
 */
export function planBlockStart(
  block: BlockSpan,
  anchor: PlaybackAnchor,
  ctxNow: number,
  stopAtMs: number | null = null,
): BlockStart | null {
  const endMs = stopAtMs === null ? blockEndMs(block) : Math.min(blockEndMs(block), stopAtMs);
  // The earliest sessionMs still playable: the anchor, or wherever the clock already is.
  const nowMs = anchor.anchorMs + Math.max(0, ctxNow - anchor.anchorCtx) * 1000 * anchor.rate;
  const fromMs = Math.max(block.startMs, anchor.anchorMs, nowMs);
  if (fromMs >= endMs) return null;
  return {
    when: Math.max(ctxTimeForMs(anchor, fromMs), anchor.anchorCtx),
    offsetS: (fromMs - block.startMs) / 1000,
    durationS: endMs < blockEndMs(block) ? (endMs - fromMs) / 1000 : null,
  };
}

/** `true` while a lane has less than the lookahead decoded past the playhead. */
export function needsDecode(
  decodedUntilMs: number,
  positionMs: number,
  lookaheadMs: number = LOOKAHEAD_MS,
): boolean {
  return decodedUntilMs < positionMs + lookaheadMs;
}

/** The blocks that are still (partly) ahead of the playhead; the rest can be released. */
export function retainedBlocks<T extends BlockSpan>(blocks: readonly T[], positionMs: number): T[] {
  return blocks.filter((block) => blockEndMs(block) > positionMs);
}

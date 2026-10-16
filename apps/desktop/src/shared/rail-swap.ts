/**
 * The rail's slim <-> expanded swap timing, shared by main (which moves the
 * window, `windows/rail-controller.ts`) and the rail's renderer (which keeps
 * showing the old content until the old rail is out of sight).
 *
 * `outMs`: the old rail slides into the wall. `gapMs`: out of sight, the
 * renderer swaps its content and reports the new height, and main waits for
 * it before seating the new size. `inMs`: the new rail slides in.
 */
export const RAIL_SWAP = {
  outMs: 130,
  gapMs: 60,
  inMs: 190,
  fadeSlidePx: 24,
  frameMs: 16,
} as const;

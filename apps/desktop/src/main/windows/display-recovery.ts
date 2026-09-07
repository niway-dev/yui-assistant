/**
 * A window becomes unreachable when the display it was placed on is
 * unplugged — its saved bounds still point at a rectangle no surviving
 * screen covers. This module answers "is it still reachable?" and "where
 * does it go instead?" in plain rectangle arithmetic, with no idea what a
 * `BrowserWindow` or Electron's `screen` module is: `src/main/index.ts` is
 * the only place that asks Electron for real displays and feeds the result
 * through here, which is what makes the two functions below unit-testable
 * without a live window.
 */
export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Below this, a window is treated as gone rather than merely off-corner — see `isReachable`. */
const DEFAULT_MIN_VISIBLE = 80;

/**
 * True when at least one display's work area overlaps these bounds by
 * `minVisible` pixels in both axes. A sliver of overlap is not "reachable"
 * in any useful sense — a person cannot grab a title bar that is ten pixels
 * wide — so the default floor is generous, not zero.
 */
export function isReachable(
  bounds: Rect,
  workAreas: readonly Rect[],
  minVisible = DEFAULT_MIN_VISIBLE,
): boolean {
  return workAreas.some((workArea) => {
    const overlapWidth =
      Math.min(bounds.x + bounds.width, workArea.x + workArea.width) -
      Math.max(bounds.x, workArea.x);
    const overlapHeight =
      Math.min(bounds.y + bounds.height, workArea.y + workArea.height) -
      Math.max(bounds.y, workArea.y);
    return overlapWidth >= minVisible && overlapHeight >= minVisible;
  });
}

/**
 * Where a stranded window goes: centred on the fallback work area, keeping
 * its size. Floored rather than rounded — a centred rectangle on an
 * odd-pixel remainder has no "correct" half-pixel to round to, and flooring
 * keeps the window fully inside the work area rather than one pixel past it.
 */
export function rehomeBounds(bounds: Rect, fallback: Rect): Rect {
  return {
    x: fallback.x + Math.floor((fallback.width - bounds.width) / 2),
    y: fallback.y + Math.floor((fallback.height - bounds.height) / 2),
    width: bounds.width,
    height: bounds.height,
  };
}

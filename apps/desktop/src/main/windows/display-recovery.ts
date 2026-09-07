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

/** The space left between the two windows when they are laid out as a pair. */
const GATHER_GAP = 12;

export interface Size {
  width: number;
  height: number;
}

export interface GatheredLayout {
  widget: Rect;
  panel: Rect;
}

/**
 * Where both session windows go when the person asks for them here.
 *
 * This is one decision about a pair, deliberately, rather than two
 * placements that happen to run in sequence. Placing them one at a time is
 * what produced the bug this replaced: centring the widget first consumed
 * the room the panel needed on its right, so the panel clamped back against
 * the work area's edge and landed on top of the widget — on a 1440-wide
 * laptop, not an exotic screen.
 *
 * Side by side with the widget on the left, the pair centred, whenever the
 * two fit across the work area. When they do not, they stack instead: a row
 * that does not fit cannot be laid out as a row, and a stack at least keeps
 * both reachable. Everything is clamped into the work area, so neither
 * window is ever placed where it cannot be grabbed.
 */
export function gatherLayout(workArea: Rect, widget: Size, panel: Size): GatheredLayout {
  const rowWidth = widget.width + GATHER_GAP + panel.width;

  if (rowWidth <= workArea.width) {
    const startX = workArea.x + Math.floor((workArea.width - rowWidth) / 2);
    return {
      widget: { ...centreVertically(workArea, widget), x: startX },
      panel: { ...centreVertically(workArea, panel), x: startX + widget.width + GATHER_GAP },
    };
  }

  const columnHeight = widget.height + GATHER_GAP + panel.height;
  const startY = workArea.y + Math.max(0, Math.floor((workArea.height - columnHeight) / 2));
  return {
    widget: { ...centreHorizontally(workArea, widget), y: startY },
    panel: {
      ...centreHorizontally(workArea, panel),
      y: startY + widget.height + GATHER_GAP,
    },
  };
}

function centreVertically(workArea: Rect, size: Size): Rect {
  return {
    x: workArea.x,
    y: workArea.y + Math.max(0, Math.floor((workArea.height - size.height) / 2)),
    width: size.width,
    height: size.height,
  };
}

function centreHorizontally(workArea: Rect, size: Size): Rect {
  return {
    x: workArea.x + Math.max(0, Math.floor((workArea.width - size.width) / 2)),
    y: workArea.y,
    width: size.width,
    height: size.height,
  };
}

import type { SessionWindowLayout } from "@shared/types";

/**
 * The widget window's fixed size for each of its two states (spec "Position,
 * size and persistence"). Deliberately below `MIN_WINDOW_SIZE` for
 * `collapsed` (72 < 240) and never clamped to it: the floor exists to protect
 * a hand-edited or stale *stored* size, and the widget's size is not stored —
 * it is derived from its state, every time.
 */
export const SESSION_WINDOW_SIZES = {
  collapsed: { width: 640, height: 72 },
  expanded: { width: 400, height: 560 },
} as const;

export interface ResolvedSessionWindowSize {
  width: number;
  height: number;
  resizable: boolean;
}

/**
 * The widget's own size for the state it is in, never resizable.
 *
 * There used to be a second branch here: while the panel lived inside this
 * same window, "panel shown" resolved to the person's own stored panel size
 * and made the window resizable, which is what squeezed the expanded card and
 * the thread into one set of bounds. The panel is its own window now, with
 * its own store (`panel-window.ts`), so that branch is gone along with the
 * defect it created — this function has one job and one answer per state.
 */
export function resolveSessionWindowSize(layout: SessionWindowLayout): ResolvedSessionWindowSize {
  return { ...SESSION_WINDOW_SIZES[layout.widget], resizable: false };
}

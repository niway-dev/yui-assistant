import type { SessionWindowLayout } from "@shared/types";

/**
 * The widget window's fixed size for each of its two states (spec "Position,
 * size and persistence"). Deliberately below `MIN_WINDOW_SIZE` for
 * `collapsed` (72 < 240) and never clamped to it: the floor exists to protect
 * a hand-edited or stale *stored* size, and the widget's size is not stored —
 * it is derived from its state, every time.
 *
 * These are window sizes, and the widget the design doc measures is the glass
 * shell *inside* them: 52px tall collapsed, 272px wide expanded (§7.1, §7.2).
 * The difference is the transparent margin `widget-surface.module.css` keeps
 * around the shell so its drop shadow has somewhere to fall — a frameless
 * window draws no shadow of its own (`hasShadow: false`), so the shadow that
 * separates the widget from a bright backdrop has to be painted by CSS, and a
 * shell flush against the window edge would clip it.
 *
 * The margin is `SHELL_MARGIN` on every side, so the two numbers stay derived
 * from the doc's rather than drifting from it by hand.
 */
const SHELL_MARGIN = 10;

export const SESSION_WINDOW_SIZES = {
  collapsed: { width: 400 + SHELL_MARGIN * 2, height: 52 + SHELL_MARGIN * 2 },
  expanded: { width: 272 + SHELL_MARGIN * 2, height: 420 + SHELL_MARGIN * 2 },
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

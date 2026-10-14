import type { SessionWindowLayout } from "@shared/types";

/**
 * The rail's width in each of its two states, and the height it starts from
 * until the renderer has measured its content. The design's own numbers: a
 * 60px slim rail and a 280px expanded one.
 *
 * Width is the part that is fixed. Height is the content's: the renderer
 * measures it (`useContentHeight`) in both states and `resolveSessionWindowSize`
 * uses that measurement; the heights here are only the fallback for the
 * instant before the first measurement, and for environments with no layout.
 * They are deliberately close to what the real rail measures so the window
 * does not visibly jump when the number arrives.
 *
 * The OS material fills the window rect (`glassMaterial`), so the shell fills
 * the window with no margin around it — see the history in `git log` for why
 * the old 10px margin turned into a frosted halo.
 */
export const SESSION_WINDOW_SIZES = {
  collapsed: { width: 60, height: 420 },
  expanded: { width: 280, height: 620 },
} as const;

/**
 * The floor `BrowserWindow` enforces on the widget's window, derived from the
 * sizes above rather than written beside them.
 *
 * It has to be at most the smallest size the rail ever asks for on each axis,
 * or the floor silently wins: `setSize` is clamped to the minimum, with no
 * error and nothing in the layout code to notice. The height floor is a real
 * number now that the rail's height is measured content: it only stops a
 * degenerate measurement (an empty tree) from collapsing the window to nothing.
 */
export const SESSION_WINDOW_FLOOR = {
  width: Math.min(SESSION_WINDOW_SIZES.collapsed.width, SESSION_WINDOW_SIZES.expanded.width),
  height: 120,
} as const;

export interface ResolvedSessionWindowSize {
  width: number;
  height: number;
  resizable: boolean;
}

/**
 * The rail's desired size for the state it is in, never resizable.
 *
 * The measured content height is honoured in both states, floored but not
 * capped here: the ceiling is the work area of the display the rail is on,
 * and this function has never heard of displays. `resolveRailBounds`
 * (`rail-placement.ts`) applies it.
 */
export function resolveSessionWindowSize(layout: SessionWindowLayout): ResolvedSessionWindowSize {
  const size = SESSION_WINDOW_SIZES[layout.widget];
  if (layout.contentHeight === undefined) return { ...size, resizable: false };
  const height = Math.max(SESSION_WINDOW_FLOOR.height, Math.round(layout.contentHeight));
  return { width: size.width, height, resizable: false };
}

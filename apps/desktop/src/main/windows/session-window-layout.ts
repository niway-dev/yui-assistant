import type { SessionWindowLayout } from "@shared/types";

/**
 * The widget window's fixed size for each of its two states (spec "Position,
 * size and persistence"). Deliberately below `MIN_WINDOW_SIZE` for
 * `collapsed` (72 < 240) and never clamped to it: the floor exists to protect
 * a hand-edited or stale *stored* size, and the widget's size is not stored —
 * it is derived from its state, every time.
 *
 * These are the design doc's own numbers, unmodified: a 52px-tall bar
 * collapsed, a 272px-wide card expanded (§7.1, §7.2).
 *
 * They used to carry a 10px margin on every side, which is where the shell's
 * CSS drop shadow fell on a window that drew none of its own. The shadow
 * comes from the OS now (`glassMaterial`), and the OS material fills the
 * window rect — so that margin would render as a frosted halo around the
 * shell rather than as empty space. The shell fills the window instead, and
 * the window is exactly the widget.
 */
export const SESSION_WINDOW_SIZES = {
  /**
   * 52 tall is the doc's. The width is ours — the doc fixes the bar's height
   * and the card's width, never this — and was 420 for the row of controls
   * with the exposure badge in it (`ExposureBadge`). It is 512 now: Yui
   * carries a status dot and a label beside her (`SessionStatus` in
   * `widget.tsx`, spec "Yui becomes the session's status indicator"), and
   * "Transcribing…" has to fit without pushing Pause, Stop, the timer,
   * Capture and the panel toggle into a horizontal scrollbar — which takes
   * its height out of the layout viewport, which is how a shell ends up
   * shorter than its own window. See `app.module.css`'s `.shell`.
   */
  collapsed: { width: 512, height: 52 },
  /**
   * 358 is the expanded card's own content height, measured in the running
   * app rather than guessed: header 36, profile 49, session 45, meters 48,
   * display 35, Capture 36, the panel row 36, six 8px gaps and 12px of card
   * padding on each side.
   *
   * It was 420, which left 62px of window the card did not fill. The surface
   * centres the card, so that surplus showed up as two transparent bands
   * above and below the glass — read as sloppy padding, which is exactly what
   * it was. Pausing adds a line and the card scrolls those few pixels; that is
   * the better trade than carrying dead space in every other state.
   */
  expanded: { width: 272, height: 358 },
} as const;

/**
 * The floor `BrowserWindow` enforces on the widget's window, derived from the
 * sizes above rather than written beside them.
 *
 * It has to be at most the smallest size the widget ever asks for on each
 * axis, or the floor silently wins: `setSize` is clamped to the minimum, with
 * no error and nothing in the layout code to notice. It was hardcoded as
 * `{ 320, 56 }` — the right answer for a 640×72 collapsed bar, and quietly the
 * wrong one from the moment those numbers moved. It cost the widget both of
 * this branch's sizes at once: a 52px bar rendered 56 tall, so the 52px shell
 * sat centred inside it with two pixels of window either side and read as a
 * double border, and the 272px expanded card was forced out to 320.
 */
export const SESSION_WINDOW_FLOOR = {
  width: Math.min(SESSION_WINDOW_SIZES.collapsed.width, SESSION_WINDOW_SIZES.expanded.width),
  height: Math.min(SESSION_WINDOW_SIZES.collapsed.height, SESSION_WINDOW_SIZES.expanded.height),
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
/**
 * How tall the expanded widget is allowed to grow before it scrolls instead.
 *
 * A widget is a widget: it floats over someone's call, and a profile with
 * forty checklist items must not turn it into a full-height panel. Past this
 * the card keeps its own scroll — which is the right answer at that size,
 * and the wrong one at 380.
 */
const EXPANDED_MAX_HEIGHT = 640;

export function resolveSessionWindowSize(layout: SessionWindowLayout): ResolvedSessionWindowSize {
  const size = SESSION_WINDOW_SIZES[layout.widget];
  if (layout.widget !== "expanded" || layout.expandedHeight === undefined) {
    return { ...size, resizable: false };
  }

  // Clamped at both ends: the floor is what `BrowserWindow` would enforce
  // anyway (silently), and the ceiling is what keeps a widget a widget.
  const height = Math.min(
    EXPANDED_MAX_HEIGHT,
    Math.max(SESSION_WINDOW_FLOOR.height, Math.round(layout.expandedHeight)),
  );
  return { width: size.width, height, resizable: false };
}

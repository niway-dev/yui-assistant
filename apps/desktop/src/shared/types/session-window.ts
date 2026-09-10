/**
 * The widget window's own state (spec "Position, size and persistence"): the
 * widget is either collapsed or expanded, and main sizes its window to
 * whichever it is.
 *
 * The panel used to be the other half of this: it lived inside the same
 * window, so the renderer had to report whether it was showing for main to
 * size around it. The panel is its own OS window now — its visibility is a
 * window state the router owns and its size is the person's own — so the
 * layout the renderer reports is the widget's state and nothing else.
 */
export const WIDGET_STATES = ["collapsed", "expanded"] as const;
export type WidgetState = (typeof WIDGET_STATES)[number];

/** What the widget window is showing — the renderer reports it, main sizes the window to fit. */
export interface SessionWindowLayout {
  widget: WidgetState;
  /**
   * How tall the expanded card's content actually is, in CSS pixels, as the
   * renderer measures it.
   *
   * The collapsed bar is one fixed row and needs no such thing. The expanded
   * card does: its height depends on what the session is doing — a profile
   * with a summary line is taller than one without, pausing adds a note,
   * pending transcription adds a warning — and a window sized to a constant
   * is wrong in every state but the one it was measured in. Too small and the
   * card scrolls with its last row cut off; too large and the surplus shows as
   * empty window around the glass.
   *
   * Optional because it is a measurement, and a measurement can be absent:
   * before the first observation, and in any environment without layout.
   * `resolveSessionWindowSize` falls back to the built-in size then.
   */
  expandedHeight?: number;
}

export function isSessionWindowLayout(value: unknown): value is SessionWindowLayout {
  if (typeof value !== "object" || value === null) return false;
  const v = value as Record<string, unknown>;
  if (!(WIDGET_STATES as readonly string[]).includes(v["widget"] as string)) return false;
  const height = v["expandedHeight"];
  // Rejected rather than coerced: a NaN or an Infinity reaching `setSize`
  // is a window with no size at all.
  return height === undefined || (typeof height === "number" && Number.isFinite(height));
}

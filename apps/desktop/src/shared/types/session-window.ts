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
}

export function isSessionWindowLayout(value: unknown): value is SessionWindowLayout {
  if (typeof value !== "object" || value === null) return false;
  const v = value as Record<string, unknown>;
  return (WIDGET_STATES as readonly string[]).includes(v["widget"] as string);
}

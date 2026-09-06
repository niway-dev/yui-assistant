/**
 * The session window's own layout state (spec "Sizing"): the widget is
 * either collapsed or expanded, and the panel is either open or closed. The
 * renderer reports this so main can size the OS window to fit.
 */
export const WIDGET_STATES = ["collapsed", "expanded"] as const;
export type WidgetState = (typeof WIDGET_STATES)[number];

/** What the session window is showing — the renderer reports it, main sizes the window to fit (spec "Sizing"). */
export interface SessionWindowLayout {
  widget: WidgetState;
  panel: boolean;
}

export function isSessionWindowLayout(value: unknown): value is SessionWindowLayout {
  if (typeof value !== "object" || value === null) return false;
  const v = value as Record<string, unknown>;
  return (
    (WIDGET_STATES as readonly string[]).includes(v["widget"] as string) &&
    typeof v["panel"] === "boolean"
  );
}

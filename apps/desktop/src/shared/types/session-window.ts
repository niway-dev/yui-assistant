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

/**
 * `collapsed` is the design's "Slim" rail (60px wide), `expanded` its full
 * 280px rail. The names predate the rail and stay: renaming them would touch
 * every test and the persisted vocabulary for no behavioural gain.
 */

/** What the widget window is showing — the renderer reports it, main sizes the window to fit. */
export interface SessionWindowLayout {
  widget: WidgetState;
  /**
   * How tall the rail's content actually is, in CSS pixels, as the renderer
   * measures it — in both states.
   *
   * The rail is as tall as what it holds: a profile with a summary line is
   * taller than one without, pausing adds a note, pending transcription adds
   * a warning, and the slim rail has its own height. A window sized to a
   * constant is wrong in every state but the one it was measured in. Too small
   * and the rail scrolls with its last row cut off; too large and the surplus
   * shows as empty window around the glass. Main caps it to the work area.
   *
   * Optional because it is a measurement, and a measurement can be absent:
   * before the first observation, right after a state change (the other
   * state's number is dropped, not reused), and in any environment without
   * layout. `resolveSessionWindowSize` falls back to a built-in height then.
   */
  contentHeight?: number;
}

export function isSessionWindowLayout(value: unknown): value is SessionWindowLayout {
  if (typeof value !== "object" || value === null) return false;
  const v = value as Record<string, unknown>;
  if (!(WIDGET_STATES as readonly string[]).includes(v["widget"] as string)) return false;
  const height = v["contentHeight"];
  // Rejected rather than coerced: a NaN or an Infinity reaching `setSize`
  // is a window with no size at all.
  return height === undefined || (typeof height === "number" && Number.isFinite(height));
}

/** The display edge the rail is flush against. Rounded only on the inner side. */
export const RAIL_SIDES = ["left", "right"] as const;
export type RailSide = (typeof RAIL_SIDES)[number];

export function isRailSide(value: unknown): value is RailSide {
  return (RAIL_SIDES as readonly unknown[]).includes(value);
}

/** Left to right, as the panel header shows its five tabs (spec "The panel"). Shared because the rail asks main to open the panel on one of them. */
export const PANEL_TABS = ["answers", "thread", "checklist", "script", "recaps"] as const;
export type PanelTab = (typeof PANEL_TABS)[number];

export function isPanelTab(value: unknown): value is PanelTab {
  return (PANEL_TABS as readonly unknown[]).includes(value);
}

/**
 * How long the rail lingers after a session ends, showing its "Session ended"
 * card. Main keeps the widget window up this long (`window-router.ts`) and the
 * rail's renderer clears the card after the same time, so the two agree.
 */
export const SESSION_ENDED_CARD_MS = 3_000;

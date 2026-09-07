import type { SessionWindowLayout } from "@shared/types";
import { MIN_WINDOW_SIZE } from "../overlay/overlay-window-state";

/**
 * The session window's fixed sizes for each widget state, plus the default
 * panel size when the person has never resized it. `collapsed` and
 * `expanded` are the widget's own dimensions — deliberately below
 * `MIN_WINDOW_SIZE` for `collapsed` (72 < 240) — and are never clamped to
 * the floor; only a *stored* panel size goes through that floor, in
 * `resolveSessionWindowSize` below.
 */
export const SESSION_WINDOW_SIZES = {
  collapsed: { width: 640, height: 72 },
  expanded: { width: 400, height: 560 },
  panelDefault: { width: 680, height: 760 },
} as const;

export interface ResolvedSessionWindowSize {
  width: number;
  height: number;
  resizable: boolean;
}

/**
 * Panel shown → the person's own panel size (or the default), resizable;
 * panel hidden → the widget's fixed size, not resizable.
 *
 * `MIN_WINDOW_SIZE` is applied only to `storedPanelSize` — a floor that
 * exists to protect a hand-edited or stale stored size, not the widget's own
 * fixed dimensions. Clamping the widget's fixed sizes to that floor would
 * make the collapsed bar 240px tall instead of 72.
 */
export function resolveSessionWindowSize(
  layout: SessionWindowLayout,
  storedPanelSize: { width: number; height: number } | undefined,
): ResolvedSessionWindowSize {
  if (!layout.panel) {
    return { ...SESSION_WINDOW_SIZES[layout.widget], resizable: false };
  }
  const size = storedPanelSize ?? SESSION_WINDOW_SIZES.panelDefault;
  return {
    width: Math.max(size.width, MIN_WINDOW_SIZE.width),
    height: Math.max(size.height, MIN_WINDOW_SIZE.height),
    resizable: true,
  };
}

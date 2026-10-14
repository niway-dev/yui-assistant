import type { RailSide } from "@shared/types";
import type { Rect } from "./display-recovery";

/**
 * Where the rail goes, in plain rectangle arithmetic. Like
 * `display-recovery.ts` this module has never heard of a `BrowserWindow` or
 * Electron's `screen`: `rail-controller.ts` reads real displays, feeds them
 * through here and applies the answer, which is what makes every decision
 * below unit-testable.
 *
 * The rail is a strip flush against the left or right edge of a display. It
 * is never "floating" for good: a drag is a request to be re-seated on the
 * nearest edge, and `snapRail` answers it.
 */

/** Gap between the work area's top and the rail's, until the person moves it. The design's own 70px. */
export const RAIL_TOP_OFFSET = 70;

/** Room left under a rail that was capped by the work area, so it never touches the Dock or taskbar. */
export const RAIL_BOTTOM_MARGIN = 16;

/** The shortest a rail is ever squeezed to when the work area is short; below this it is a sliver nobody can use. */
export const RAIL_MIN_HEIGHT = 120;

/** What a display with no remembered placement gets: the right edge, 70px down. */
export const DEFAULT_RAIL_PLACEMENT: RailPlacement = { side: "right", y: RAIL_TOP_OFFSET };

export interface RailPlacement {
  side: RailSide;
  /** Distance from the work area's top to the rail's top, in px. Relative so it survives the Dock moving. */
  y: number;
}

/** One display, as the rail needs to know it. `id` is Electron's numeric id as a string, so it can be a JSON key. */
export interface DisplayInfo {
  id: string;
  workArea: Rect;
}

export interface RailSize {
  width: number;
  height: number;
}

const clamp = (value: number, min: number, max: number): number =>
  Math.max(min, Math.min(value, Math.max(min, max)));

/**
 * The rail's window rectangle on a work area: flush to the placement's edge,
 * as tall as its content, and always fully inside the work area.
 *
 * Tall content is capped at the room under the rail's *default* top
 * (design: `maxHeight = H - top - 16`), so it scrolls instead of reaching the
 * Dock. A rail the person left lower than that is shifted up to fit rather
 * than squeezed: they chose where its top is, not that it should shrink.
 */
export function resolveRailBounds(workArea: Rect, placement: RailPlacement, size: RailSize): Rect {
  const y = Math.max(0, Math.round(placement.y));
  const room = Math.max(
    RAIL_MIN_HEIGHT,
    workArea.height - Math.min(y, RAIL_TOP_OFFSET) - RAIL_BOTTOM_MARGIN,
  );
  const height = Math.min(size.height, workArea.height, room);
  return {
    x: placement.side === "left" ? workArea.x : workArea.x + workArea.width - size.width,
    y: workArea.y + clamp(y, 0, workArea.height - height),
    width: size.width,
    height,
  };
}

/** Which edge a rectangle is nearer to: the side of the work area its centre is on. */
export function nearestSide(bounds: Rect, workArea: Rect): RailSide {
  const centre = bounds.x + bounds.width / 2;
  return centre < workArea.x + workArea.width / 2 ? "left" : "right";
}

function overlapArea(a: Rect, b: Rect): number {
  const w = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
  const h = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
  return w > 0 && h > 0 ? w * h : 0;
}

/**
 * The display a dropped window belongs to: the one it overlaps most, and when
 * it overlaps none (dropped in a gap between screens, or half-way off the
 * desktop) the one whose work area is nearest to its centre.
 */
export function pickDisplay(bounds: Rect, displays: readonly DisplayInfo[]): DisplayInfo | null {
  let best: DisplayInfo | null = null;
  let bestArea = 0;
  for (const display of displays) {
    const area = overlapArea(bounds, display.workArea);
    if (area > bestArea) {
      best = display;
      bestArea = area;
    }
  }
  if (best) return best;

  const cx = bounds.x + bounds.width / 2;
  const cy = bounds.y + bounds.height / 2;
  let nearest: DisplayInfo | null = null;
  let nearestDistance = Number.POSITIVE_INFINITY;
  for (const display of displays) {
    const w = display.workArea;
    const dx = Math.max(w.x - cx, 0, cx - (w.x + w.width));
    const dy = Math.max(w.y - cy, 0, cy - (w.y + w.height));
    const distance = dx * dx + dy * dy;
    if (distance < nearestDistance) {
      nearest = display;
      nearestDistance = distance;
    }
  }
  return nearest;
}

export interface SnapResult {
  displayId: string;
  placement: RailPlacement;
}

/**
 * Drag release: seat the rail on the nearest left/right edge of the display it
 * was dropped on, keeping its y (clamped into that work area). `null` only
 * when there are no displays at all.
 */
export function snapRail(bounds: Rect, displays: readonly DisplayInfo[]): SnapResult | null {
  const display = pickDisplay(bounds, displays);
  if (!display) return null;
  const { workArea } = display;
  return {
    displayId: display.id,
    placement: {
      side: nearestSide(bounds, workArea),
      y: clamp(Math.round(bounds.y - workArea.y), 0, workArea.height - bounds.height),
    },
  };
}

/**
 * The display the rail lives on right now: the one the person put it on,
 * and — only while that one is unplugged — the primary. The person's choice is
 * never overwritten by the fallback, so plugging the display back in brings
 * the rail home without anyone asking.
 */
export function resolveActiveDisplay(
  preferredId: string | null,
  displays: readonly DisplayInfo[],
  primaryId: string | null,
): DisplayInfo | null {
  return (
    displays.find((display) => display.id === preferredId) ??
    displays.find((display) => display.id === primaryId) ??
    displays[0] ??
    null
  );
}

/** The selector popover's width: the design's own 316px, wider than the 280px rail it hangs beside. */
export const POPOVER_WIDTH = 316;

/** Gap between the rail and the popover beside it. */
export const POPOVER_GAP = 10;

/**
 * Where a selector popover goes: beside the rail, toward the interior of the
 * display — left of a right-edge rail, right of a left-edge one — a 10px gap
 * away, with its top on the trigger row's top, then moved back inside the work
 * area if it would hang off the bottom or top. `rail` and `anchor` are in
 * screen coordinates (the caller adds the rail window's origin to the trigger
 * rectangle the renderer measured). A popover taller than the work area is
 * capped to it and its content scrolls.
 */
export function popoverBounds(
  rail: Rect,
  side: RailSide,
  anchor: Rect,
  workArea: Rect,
  height: number,
): Rect {
  const cappedHeight = Math.min(Math.max(1, Math.round(height)), workArea.height);
  const width = Math.min(POPOVER_WIDTH, workArea.width);
  const x = side === "right" ? rail.x - POPOVER_GAP - width : rail.x + rail.width + POPOVER_GAP;
  return {
    x: clamp(x, workArea.x, workArea.x + workArea.width - width),
    y: clamp(anchor.y, workArea.y, workArea.y + workArea.height - cappedHeight),
    width,
    height: cappedHeight,
  };
}

export type NudgeDirection = "up" | "down" | "left" | "right";

/**
 * The four `moveWidget*` shortcuts, in rail terms: left and right switch
 * edge, up and down move by 10% of the work area's height (the same step the
 * old free-floating move used), staying inside the work area.
 */
export function nudgePlacement(
  direction: NudgeDirection,
  placement: RailPlacement,
  workArea: Rect,
  railHeight: number,
): RailPlacement {
  const step = Math.round(workArea.height * 0.1);
  const maxY = Math.max(0, workArea.height - railHeight);
  switch (direction) {
    case "left":
      return { ...placement, side: "left" };
    case "right":
      return { ...placement, side: "right" };
    case "up":
      return { ...placement, y: clamp(Math.min(placement.y, maxY) - step, 0, maxY) };
    case "down":
      return { ...placement, y: clamp(Math.min(placement.y, maxY) + step, 0, maxY) };
  }
}

/**
 * What the person has put where, per display: `{ [displayId]: { side, y } }`,
 * plus which display the rail was last put on. Persisted, so it is sanitised
 * on the way in like every other stored shape here.
 */
export interface RailMemory {
  active: string | null;
  placements: Record<string, RailPlacement>;
}

export const EMPTY_RAIL_MEMORY: RailMemory = { active: null, placements: {} };

export function sanitizeRailMemory(raw: unknown): RailMemory {
  if (typeof raw !== "object" || raw === null) return { active: null, placements: {} };
  const value = raw as Record<string, unknown>;
  const placements: Record<string, RailPlacement> = {};
  const rawPlacements = value["placements"];
  if (typeof rawPlacements === "object" && rawPlacements !== null) {
    for (const [id, entry] of Object.entries(rawPlacements)) {
      if (typeof entry !== "object" || entry === null) continue;
      const { side, y } = entry as Record<string, unknown>;
      if ((side !== "left" && side !== "right") || typeof y !== "number" || !Number.isFinite(y)) {
        continue;
      }
      placements[id] = { side, y: Math.max(0, Math.round(y)) };
    }
  }
  const active = typeof value["active"] === "string" ? value["active"] : null;
  return { active, placements };
}

export function placementFor(memory: RailMemory, displayId: string): RailPlacement {
  return memory.placements[displayId] ?? DEFAULT_RAIL_PLACEMENT;
}

/** The memory with this display's placement set and this display marked as the rail's home. */
export function remember(
  memory: RailMemory,
  displayId: string,
  placement: RailPlacement,
): RailMemory {
  return { active: displayId, placements: { ...memory.placements, [displayId]: placement } };
}

/**
 * Whether a window `move` event is the echo of a move main made itself, as
 * opposed to the person dragging.
 *
 * Both session windows are moved by main (`setBounds`) and by the person, and
 * both produce the same `move` event. Main remembers the position it asked
 * for and when; an event at that position, or any event inside the short
 * window right after the call (some platforms report an intermediate
 * position first), is main's own.
 */
export function isProgrammaticMove(
  actual: { x: number; y: number },
  target: { x: number; y: number } | null,
  msSinceTargetSet: number,
  graceMs = 200,
): boolean {
  if (!target) return false;
  if (actual.x === target.x && actual.y === target.y) return true;
  return msSinceTargetSet < graceMs;
}

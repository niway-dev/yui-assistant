import type { RailSide } from "./session-window";

/**
 * The rail's two selector menus, drawn in a window of their own.
 *
 * The rail is 280px wide and its window cannot paint outside itself, and a
 * native `Menu.popup` is not content-protected — it would show up in a screen
 * share. So each menu is a small protected `BrowserWindow` beside the rail
 * (`src/main/windows/rail-popover-window.ts`). The rail's renderer owns the
 * data (the capture engine lives there); main owns where the window goes.
 */
export const RAIL_POPOVER_MENUS = ["mic", "display"] as const;
export type RailPopoverMenu = (typeof RAIL_POPOVER_MENUS)[number];

export function isRailPopoverMenu(value: unknown): value is RailPopoverMenu {
  return (RAIL_POPOVER_MENUS as readonly unknown[]).includes(value);
}

/** The trigger row's rectangle in CSS pixels, relative to the rail window's top-left. Main turns it into screen coordinates. */
export interface RailPopoverAnchor {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface RailPopoverMicDevice {
  id: string;
  /** Empty before microphone permission; the popover then numbers the device. */
  label: string;
}

/** What the rail knows about the microphone menu; the popover is a pure view of it. */
export interface RailPopoverMicContent {
  menu: "mic";
  devices: RailPopoverMicDevice[];
  /** The device capture is pinned to. `null` while it follows the system default. */
  selectedId: string | null;
  /** Capture is pinned to a device the OS no longer lists: shown greyed and not selectable. */
  unavailable: { id: string } | null;
  /** 0..1, quantised by the rail so an unchanged bar does not cost an IPC message. */
  level: number;
  /** The mic channel is live, so the selected row shows a level. */
  live: boolean;
  /** Where "Sound settings…" can be offered (macOS only). */
  soundSettings: boolean;
}

/** What the rail sends for the display menu: only the selection, since main owns the display facts. */
export interface RailPopoverDisplayContent {
  menu: "display";
  /** The display capture is pointed at. `null` means the primary one. */
  selectedId: string | null;
}

export type RailPopoverContent = RailPopoverMicContent | RailPopoverDisplayContent;

export interface RailPopoverDisplayItem {
  id: string;
  name: string;
  /** Logical (DIP) size: it gives the thumbnail its real aspect ratio. */
  width: number;
  height: number;
  scaleFactor: number;
  internal: boolean;
  /** The display the rail is on. */
  hostsRail: boolean;
}

/** The display menu as the popover window renders it: the rail's selection plus main's display facts. */
export interface RailPopoverDisplayState {
  menu: "display";
  selectedId: string | null;
  displays: RailPopoverDisplayItem[];
  /** The edge the rail is on, for the stripe on its display's thumbnail. */
  side: RailSide;
}

export type RailPopoverState = RailPopoverMicContent | RailPopoverDisplayState;

/** `open` is the rail asking for a menu; main answers with the window. */
export interface RailPopoverOpenRequest {
  anchor: RailPopoverAnchor;
  content: RailPopoverContent;
}

/** Why the popover went away. `escape` and `select` hand focus back to the trigger; the others leave it where the person put it. */
export const RAIL_POPOVER_CLOSE_REASONS = [
  "escape",
  "select",
  "blur",
  "request",
  "session-ended",
  "rail-moved",
] as const;
export type RailPopoverCloseReason = (typeof RAIL_POPOVER_CLOSE_REASONS)[number];

export interface RailPopoverSelection {
  menu: RailPopoverMenu;
  /** A device or display id. */
  id: string;
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

export function isRailPopoverAnchor(value: unknown): value is RailPopoverAnchor {
  if (typeof value !== "object" || value === null) return false;
  const v = value as Record<string, unknown>;
  return (
    isFiniteNumber(v["x"]) &&
    isFiniteNumber(v["y"]) &&
    isFiniteNumber(v["width"]) &&
    isFiniteNumber(v["height"])
  );
}

export function isRailPopoverContent(value: unknown): value is RailPopoverContent {
  if (typeof value !== "object" || value === null) return false;
  const v = value as Record<string, unknown>;
  if (v["menu"] === "display") {
    return v["selectedId"] === null || typeof v["selectedId"] === "string";
  }
  if (v["menu"] !== "mic") return false;
  const devices = v["devices"];
  return (
    Array.isArray(devices) &&
    devices.every(
      (d) =>
        typeof d === "object" &&
        d !== null &&
        typeof (d as Record<string, unknown>)["id"] === "string" &&
        typeof (d as Record<string, unknown>)["label"] === "string",
    ) &&
    (v["selectedId"] === null || typeof v["selectedId"] === "string") &&
    (v["unavailable"] === null ||
      (typeof v["unavailable"] === "object" &&
        typeof (v["unavailable"] as Record<string, unknown>)["id"] === "string")) &&
    isFiniteNumber(v["level"]) &&
    typeof v["live"] === "boolean" &&
    typeof v["soundSettings"] === "boolean"
  );
}

export function isRailPopoverSelection(value: unknown): value is RailPopoverSelection {
  if (typeof value !== "object" || value === null) return false;
  const v = value as Record<string, unknown>;
  return isRailPopoverMenu(v["menu"]) && typeof v["id"] === "string" && v["id"].length > 0;
}

export function isRailPopoverCloseReason(value: unknown): value is RailPopoverCloseReason {
  return (RAIL_POPOVER_CLOSE_REASONS as readonly unknown[]).includes(value);
}

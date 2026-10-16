import type { RailSide } from "@shared/types";
import type { OverlayWindowStateStore } from "../overlay/overlay-window-state";
import { isReachable, rehomeBounds, type Rect } from "./display-recovery";
import { dockPanelBounds } from "./panel-window";
import { SESSION_WINDOW_SIZES } from "./session-window-layout";
import {
  isProgrammaticMove,
  nudgePlacement,
  resolveActiveDisplay,
  resolveRailBounds,
  snapRail,
  type DisplayInfo,
  type NudgeDirection,
  type RailSize,
} from "./rail-placement";
import type { RailPlacementStore } from "./rail-placement-store";

/** The part of a `BrowserWindow` the controller touches, so a fake can stand in for it in tests. */
export interface PlacedWindow {
  getBounds(): Rect;
  /** `animate` is honoured on macOS only (Electron); elsewhere it is ignored. */
  setBounds(bounds: Rect, animate?: boolean): void;
  on(event: "move" | "moved" | "resize", listener: () => void): unknown;
  isDestroyed(): boolean;
}

interface DisplayLike {
  id: number;
  workArea: Rect;
}

/** The part of Electron's `screen` the controller reads. */
export interface ScreenLike {
  getAllDisplays(): DisplayLike[];
  getPrimaryDisplay(): DisplayLike;
  getDisplayNearestPoint(point: { x: number; y: number }): DisplayLike;
  getCursorScreenPoint(): { x: number; y: number };
}

export interface RailControllerOptions {
  rail: PlacedWindow;
  panel: PlacedWindow;
  railStore: RailPlacementStore;
  panelStore: OverlayWindowStateStore;
  screen: ScreenLike;
  platform: NodeJS.Platform;
  /** The rail changed edge (or was first seated): the rail's renderer draws its corners and icons from it. */
  onSideChanged: (side: RailSide) => void;
  /** The panel's `moved` flag flipped: the panel's header shows "Return beside rail" from it. */
  onPanelMovedChanged: (moved: boolean) => void;
  now?: () => number;
}

export interface RailController {
  /** The rail's desired size changed (state or measured content): re-seat it, and the panel with it. */
  setRailSize(size: RailSize): void;
  /**
   * Seat both windows from what is remembered, now — session start, and any
   * display being added, removed or resized. The rail goes to the display it
   * lives on (the primary while its own is unplugged, home again the moment
   * it returns: the person's choice is never overwritten by the fallback), and
   * a panel the person placed by hand comes home if no display shows it.
   */
  apply(): void;
  /** The four `moveWidget*` shortcuts: left/right switch edge, up/down move y by 10%. */
  nudge(direction: NudgeDirection): void;
  /** `gatherWindows`: the rail comes to the display the cursor is on and the panel re-docks beside it. */
  gather(): void;
  /** The panel's own "Return beside rail": clear `moved` and dock it again. */
  returnPanelToRail(): void;
  readonly side: RailSide;
  readonly panelMoved: boolean;
}

/** Quiet time after the last `move` before a drag is taken to have ended (platforms with no real end-of-drag event). */
const DRAG_SETTLE_MS = 300;

/**
 * How long `move` events after an animated `setBounds` still count as main's
 * own. macOS animates a frame change over about a quarter of a second and
 * reports every intermediate position; inside the default 200ms grace some of
 * them would look like the person dragging and snap the rail mid-grow.
 */
const ANIMATED_MOVE_GRACE_MS = 450;

/** How long a slim <-> expanded toggle waits for the renderer's new height before the single animated move. */
export const GROW_COALESCE_MS = 60;

/**
 * Owns where the two session windows are. The decisions are all pure
 * (`rail-placement.ts`, `dockPanelBounds`); this is the glue that reads real
 * displays, applies the answers to real windows and tells the two apart —
 * main moving a window and the person dragging it — which is the whole
 * difficulty:
 *
 * - **Rail.** Main seats it flush to a display edge. When the person drags it
 *   (a `move` main did not cause), main waits for the drag to end and snaps it
 *   to the nearest edge of the display it was dropped on, remembering
 *   `{ side, y }` for that display. Floating is never final. Where the rail
 *   lives is the person's choice and nothing else changes it: not the
 *   screenshot display, not hiding the panel.
 * - **Panel.** While placement is automatic the panel follows the rail. The
 *   first move main did not cause marks it `moved`, persisted: from then on
 *   rail changes leave it alone and hide/show keeps it where it was left.
 */
export function createRailController(options: RailControllerOptions): RailController {
  const { rail, panel, railStore, panelStore, screen, platform } = options;
  const now = options.now ?? Date.now;

  let railSize: RailSize = SESSION_WINDOW_SIZES.collapsed;
  let lastAnimatedAt = Number.NEGATIVE_INFINITY;
  let growTimer: ReturnType<typeof setTimeout> | undefined;
  let side: RailSide = "right";
  let panelMoved = panelStore.get().moved === true;
  // What main last asked each window for, and when — see `isProgrammaticMove`.
  const asked = {
    rail: { target: null as { x: number; y: number } | null, at: 0, graceMs: 200 },
    panel: { target: null as { x: number; y: number } | null, at: 0, graceMs: 200 },
  };
  // The size the person gave the panel, kept apart from what main squeezed it
  // to on a small display so going back to a big one restores it.
  let panelPreferred = (() => {
    const stored = panelStore.get();
    return { width: stored.width, height: stored.height };
  })();

  const displays = (): DisplayInfo[] =>
    screen
      .getAllDisplays()
      .map((display) => ({ id: String(display.id), workArea: display.workArea }));

  const activeDisplay = (): DisplayInfo | null =>
    resolveActiveDisplay(railStore.get().active, displays(), String(screen.getPrimaryDisplay().id));

  const place = (
    window: PlacedWindow,
    key: "rail" | "panel",
    bounds: Rect,
    animate = false,
  ): void => {
    asked[key] = {
      target: { x: bounds.x, y: bounds.y },
      at: now(),
      graceMs: animate ? ANIMATED_MOVE_GRACE_MS : 200,
    };
    if (animate) window.setBounds(bounds, true);
    else window.setBounds(bounds);
  };

  const setSide = (next: RailSide): void => {
    if (next === side) return;
    side = next;
    options.onSideChanged(side);
  };

  const setPanelMoved = (moved: boolean): void => {
    if (moved === panelMoved) return;
    panelMoved = moved;
    const bounds = panel.getBounds();
    panelStore.update({ ...bounds, moved: moved || undefined });
    options.onPanelMovedChanged(panelMoved);
  };

  const dockPanel = (railBounds: Rect, workArea: Rect, animate = false): void => {
    if (panelMoved || panel.isDestroyed()) return;
    place(panel, "panel", dockPanelBounds(railBounds, side, workArea, panelPreferred), animate);
  };

  /** `animate`: the rail grows or shrinks in place (slim <-> expanded); the docked panel slides with it. */
  const seat = (animate = false): void => {
    const display = activeDisplay();
    if (!display || rail.isDestroyed()) return;
    const placement = railStore.placementFor(display.id);
    const bounds = resolveRailBounds(display.workArea, placement, railSize);
    setSide(placement.side);
    place(rail, "rail", bounds, animate);
    dockPanel(bounds, display.workArea, animate);
  };

  // --- the person drags the rail ---------------------------------------
  const settleRailDrag = (): void => {
    if (rail.isDestroyed()) return;
    const snapped = snapRail(rail.getBounds(), displays());
    if (!snapped) return;
    railStore.remember(snapped.displayId, snapped.placement);
    seat();
  };
  let settleTimer: ReturnType<typeof setTimeout> | undefined;
  const onRailMoved = (debounce: boolean) => (): void => {
    if (
      isProgrammaticMove(
        rail.getBounds(),
        asked.rail.target,
        now() - asked.rail.at,
        asked.rail.graceMs,
      )
    )
      return;
    if (settleTimer) clearTimeout(settleTimer);
    if (!debounce) {
      settleRailDrag();
      return;
    }
    settleTimer = setTimeout(settleRailDrag, DRAG_SETTLE_MS);
  };
  // Windows and macOS both report the end of a drag as `moved`, but on macOS
  // it is an alias of `move` and fires throughout, so it needs the settle
  // timer too; only Windows gets a true once-per-drag event.
  if (platform === "win32") rail.on("moved", onRailMoved(false));
  else rail.on("move", onRailMoved(true));

  // --- the person moves or resizes the panel ---------------------------
  const panelEcho = (): boolean =>
    isProgrammaticMove(
      panel.getBounds(),
      asked.panel.target,
      now() - asked.panel.at,
      asked.panel.graceMs,
    );
  panel.on("move", () => {
    if (panelEcho()) return;
    setPanelMoved(true);
  });
  panel.on("resize", () => {
    if (panelEcho()) return;
    const { width, height } = panel.getBounds();
    panelPreferred = { width, height };
  });

  // A hand-placed panel is left alone by the rail, so nothing re-docks it when
  // its display disappears: it is rescued the way every window always was.
  const rescueStrandedPanel = (): void => {
    if (!panelMoved || panel.isDestroyed()) return;
    const workAreas = screen.getAllDisplays().map((display) => display.workArea);
    const bounds = panel.getBounds();
    if (isReachable(bounds, workAreas)) return;
    const rehomed = rehomeBounds(bounds, screen.getPrimaryDisplay().workArea);
    place(panel, "panel", rehomed);
    panelStore.update({ ...panelStore.get(), ...rehomed });
  };

  return {
    setRailSize: (size) => {
      // Only a width change is the slim <-> expanded toggle; height follows the
      // measured content and changes all the time, so it stays instant.
      const widthChanged = size.width !== railSize.width;
      const seated = asked.rail.target !== null;
      railSize = size;
      if (growTimer) return; // the grow is still collecting its height
      if (widthChanged && seated) {
        // The new height lands a frame or two after the new width (the
        // renderer measures its new content). Two animated frames in a row
        // cut each other off and the grow stutters, so wait for it and move
        // once, width and height together.
        growTimer = setTimeout(() => {
          growTimer = undefined;
          lastAnimatedAt = now();
          seat(true);
        }, GROW_COALESCE_MS);
        return;
      }
      // A late measurement while the grow still runs animates too, or an
      // instant frame would cut it short.
      seat(seated && now() - lastAnimatedAt < ANIMATED_MOVE_GRACE_MS);
    },
    apply: () => {
      seat();
      rescueStrandedPanel();
    },
    nudge: (direction) => {
      const display = activeDisplay();
      if (!display) return;
      const next = nudgePlacement(
        direction,
        railStore.placementFor(display.id),
        display.workArea,
        rail.getBounds().height,
      );
      railStore.remember(display.id, next);
      seat();
    },
    gather: () => {
      const target = screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
      const id = String(target.id);
      railStore.remember(id, railStore.placementFor(id));
      setPanelMoved(false);
      seat();
    },
    returnPanelToRail: () => {
      setPanelMoved(false);
      seat();
    },
    get side() {
      return side;
    },
    get panelMoved() {
      return panelMoved;
    },
  };
}

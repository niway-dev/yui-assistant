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
  setBounds(bounds: Rect): void;
  /** Whole-window opacity, 0..1. Absent (or a no-op, as on Linux) means the toggle is instant. */
  setOpacity?(opacity: number): void;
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
 * Slim <-> expanded is a swap, never a grow. Animating the window's frame made
 * macOS re-render the glass and re-lay the content every frame, and it
 * stuttered however it was tuned. Instead the rail fades out sliding toward
 * its screen edge, changes size in one instant while invisible, and the new
 * rail fades in sliding back from the edge. Only opacity and position move;
 * neither re-lays anything.
 */
export const RAIL_SWAP = { outMs: 120, inMs: 170, slidePx: 24, frameMs: 16 } as const;

const easeOut = (t: number): number => 1 - (1 - t) ** 3;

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
  let swapping = false;
  let side: RailSide = "right";
  let panelMoved = panelStore.get().moved === true;
  // What main last asked each window for, and when — see `isProgrammaticMove`.
  const asked = {
    rail: { target: null as { x: number; y: number } | null, at: 0 },
    panel: { target: null as { x: number; y: number } | null, at: 0 },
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

  const place = (window: PlacedWindow, key: "rail" | "panel", bounds: Rect): void => {
    asked[key] = { target: { x: bounds.x, y: bounds.y }, at: now() };
    window.setBounds(bounds);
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

  const dockPanel = (railBounds: Rect, workArea: Rect): void => {
    if (panelMoved || panel.isDestroyed()) return;
    place(panel, "panel", dockPanelBounds(railBounds, side, workArea, panelPreferred));
  };

  const seat = (): void => {
    const display = activeDisplay();
    if (!display || rail.isDestroyed()) return;
    const placement = railStore.placementFor(display.id);
    const bounds = resolveRailBounds(display.workArea, placement, railSize);
    setSide(placement.side);
    place(rail, "rail", bounds);
    dockPanel(bounds, display.workArea);
  };

  /** Runs `frame(p)` for p in (0, 1] over `ms`, then `done`. */
  const tween = (ms: number, frame: (p: number) => void, done: () => void): void => {
    const start = now();
    const step = (): void => {
      if (rail.isDestroyed()) {
        swapping = false;
        return;
      }
      const p = Math.min(1, (now() - start) / ms);
      frame(easeOut(p));
      if (p >= 1) done();
      else setTimeout(step, RAIL_SWAP.frameMs);
    };
    setTimeout(step, RAIL_SWAP.frameMs);
  };

  /** Slide-and-fade the rail out toward its edge, re-seat it at `railSize` while invisible, slide it back in. */
  const swap = (setOpacity: (opacity: number) => void): void => {
    swapping = true;
    const toEdge = side === "right" ? 1 : -1;
    const from = rail.getBounds();
    tween(
      RAIL_SWAP.outMs,
      (p) => {
        setOpacity(1 - p);
        place(rail, "rail", { ...from, x: from.x + toEdge * RAIL_SWAP.slidePx * p });
      },
      () => {
        // Invisible now: the size change happens in one frame, at whatever
        // height the renderer measured meanwhile, and the panel re-docks.
        seat();
        const seated = rail.getBounds();
        place(rail, "rail", { ...seated, x: seated.x + toEdge * RAIL_SWAP.slidePx });
        tween(
          RAIL_SWAP.inMs,
          (p) => {
            setOpacity(p);
            place(rail, "rail", { ...seated, x: seated.x + toEdge * RAIL_SWAP.slidePx * (1 - p) });
          },
          () => {
            swapping = false;
            setOpacity(1);
            seat(); // the latest measured height, exactly on the edge
          },
        );
      },
    );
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
    if (isProgrammaticMove(rail.getBounds(), asked.rail.target, now() - asked.rail.at)) return;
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
  panel.on("move", () => {
    if (isProgrammaticMove(panel.getBounds(), asked.panel.target, now() - asked.panel.at)) return;
    setPanelMoved(true);
  });
  panel.on("resize", () => {
    if (isProgrammaticMove(panel.getBounds(), asked.panel.target, now() - asked.panel.at)) return;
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
      const widthChanged = size.width !== railSize.width;
      const seated = asked.rail.target !== null;
      railSize = size;
      // Mid-swap the size is only recorded: the swap seats it while invisible
      // and once more when it lands.
      if (swapping) return;
      const setOpacity = rail.setOpacity?.bind(rail);
      if (widthChanged && seated && setOpacity && platform !== "linux") {
        swap(setOpacity);
        return;
      }
      seat();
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

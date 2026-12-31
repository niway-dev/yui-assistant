import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { OverlayWindowStateStore } from "../overlay/overlay-window-state";
import type { Rect } from "./display-recovery";
import { PANEL_DEFAULT_SIZE } from "./panel-window";
import {
  createRailController,
  RAIL_SWAP,
  type PlacedWindow,
  type ScreenLike,
} from "./rail-controller";
import { RailPlacementStore } from "./rail-placement-store";

// Only the pure functions are tested here; loading the module must not need Electron.
vi.mock("electron", () => ({ app: {}, BrowserWindow: class {}, screen: {} }));

/** A window with no OS behind it: `setBounds` is recorded, and a test "drags" it with `drag`. */
class FakeWindow implements PlacedWindow {
  listeners = new Map<string, () => void>();
  destroyed = false;
  constructor(public bounds: Rect) {}
  getBounds = (): Rect => ({ ...this.bounds });
  opacity = 1;
  setOpacity = vi.fn((value: number) => {
    this.opacity = value;
  });
  setBounds = vi.fn((bounds: Rect) => {
    this.bounds = { ...bounds };
    this.listeners.get("move")?.();
    this.listeners.get("moved")?.();
  });
  on(event: string, listener: () => void): void {
    this.listeners.set(event, listener);
  }
  isDestroyed = (): boolean => this.destroyed;
  /** The person moves it: the window changes without main asking. */
  drag(x: number, y: number): void {
    this.bounds = { ...this.bounds, x, y };
    this.listeners.get("move")?.();
    this.listeners.get("moved")?.();
  }
}

const MAIN = { id: 1, workArea: { x: 0, y: 25, width: 1440, height: 875 } };
const SECOND = { id: 2, workArea: { x: 1440, y: 0, width: 1920, height: 1080 } };

function fakeScreen(
  displays = [MAIN, SECOND],
  cursor = { x: 10, y: 10 },
): ScreenLike & { displays: typeof displays; cursor: typeof cursor } {
  const state = { displays, cursor };
  return {
    get displays() {
      return state.displays;
    },
    set displays(value) {
      state.displays = value;
    },
    cursor,
    getAllDisplays: () => state.displays,
    getPrimaryDisplay: () => state.displays[0]!,
    getDisplayNearestPoint: (point) =>
      state.displays.find(
        (d) => point.x >= d.workArea.x && point.x < d.workArea.x + d.workArea.width,
      ) ?? state.displays[0]!,
    getCursorScreenPoint: () => state.cursor,
  };
}

describe("rail controller", () => {
  let rail: FakeWindow;
  let panel: FakeWindow;
  let railStore: RailPlacementStore;
  let panelStore: OverlayWindowStateStore;
  let screen: ReturnType<typeof fakeScreen>;
  let sides: string[];
  let moved: boolean[];
  let clock: number;
  let dir: string;

  const make = (platform: NodeJS.Platform = "darwin") =>
    createRailController({
      rail,
      panel,
      railStore,
      panelStore,
      screen,
      platform,
      onSideChanged: (side) => sides.push(side),
      onPanelMovedChanged: (value) => moved.push(value),
      now: () => clock,
    });

  beforeEach(() => {
    vi.useFakeTimers();
    dir = mkdtempSync(join(tmpdir(), "rail-controller-"));
    rail = new FakeWindow({ x: 0, y: 0, width: 420, height: 640 });
    panel = new FakeWindow({ x: 100, y: 100, ...PANEL_DEFAULT_SIZE });
    railStore = new RailPlacementStore(join(dir, "rail.json"));
    panelStore = new OverlayWindowStateStore(join(dir, "panel.json"), PANEL_DEFAULT_SIZE);
    screen = fakeScreen();
    sides = [];
    moved = [];
    clock = 10_000;
  });

  afterEach(() => vi.useRealTimers());

  /** Time passes: main's grace period for its own moves is over. */
  const later = (ms = 1000): void => {
    clock += ms;
    vi.advanceTimersByTime(ms);
  };

  /** Changes the remembered placement of the main display and re-seats from it, as a settled drag would. */
  const place = (
    controller: ReturnType<typeof createRailController>,
    change: Partial<{ side: "left" | "right"; y: number }>,
  ): void => {
    railStore.remember("1", { ...railStore.placementFor("1"), ...change });
    controller.apply();
  };

  describe("slim <-> expanded swap", () => {
    const SWAP_MS = RAIL_SWAP.outMs + RAIL_SWAP.gapMs + RAIL_SWAP.inMs + RAIL_SWAP.frameMs * 4;
    /** Time passes frame by frame, as it does for the swap's own timers. */
    const frames = (ms: number): void => {
      for (let t = 0; t < ms; t += RAIL_SWAP.frameMs) later(RAIL_SWAP.frameMs);
    };

    it("fades the rail out toward its edge, swaps the size while invisible, and fades the new one in", () => {
      const controller = make();
      controller.setRailSize({ width: 60, height: 400 });
      later();
      const slim = rail.getBounds();

      controller.setRailSize({ width: 280, height: 400 });
      // Out: moving right (toward the right edge), going transparent, still slim.
      frames(RAIL_SWAP.outMs / 2);
      expect(rail.bounds.width).toBe(60);
      expect(rail.bounds.x).toBeGreaterThan(slim.x);
      expect(rail.opacity).toBeLessThan(1);

      // The renderer's new height lands mid-swap and is the one used.
      controller.setRailSize({ width: 280, height: 620 });
      frames(SWAP_MS);

      expect(rail.opacity).toBe(1);
      // Expanded grows around the slim rail's middle: 220px taller than the
      // 400px slim rail lifts it 110px, capped by the top of the work area.
      expect(rail.bounds).toEqual({ x: 1160, y: 25, width: 280, height: 620 });
      expect(panel.bounds.x + panel.bounds.width + 12).toBe(1160);
    });

    it("is never mid-size: every frame is either the old size or the new one", () => {
      const controller = make();
      controller.setRailSize({ width: 60, height: 400 });
      later();
      rail.setBounds.mockClear();

      controller.setRailSize({ width: 280, height: 620 });
      frames(SWAP_MS);

      const widths = new Set(rail.setBounds.mock.calls.map(([bounds]) => bounds.width));
      expect([...widths].sort()).toEqual([280, 60]);
    });

    it("slides toward the left edge for a left rail", () => {
      railStore.remember("1", { side: "left", y: 70 });
      const controller = make();
      controller.setRailSize({ width: 60, height: 400 });
      later();
      const slim = rail.getBounds();

      controller.setRailSize({ width: 280, height: 400 });
      frames(RAIL_SWAP.outMs / 2);

      expect(rail.bounds.x).toBeLessThan(slim.x);
    });

    describe("on a free edge (no display beyond it)", () => {
      beforeEach(() => {
        screen.displays = [MAIN];
      });

      it("slides out into the wall and back in at full size, never fading", () => {
        const controller = make();
        controller.setRailSize({ width: 60, height: 400 });
        later();
        rail.setBounds.mockClear();

        controller.setRailSize({ width: 280, height: 620 });
        frames(SWAP_MS);

        const moves = rail.setBounds.mock.calls.map(([bounds]) => bounds);
        const slim = moves.filter((bounds) => bounds.width === 60);
        const expanded = moves.filter((bounds) => bounds.width === 280);
        // Every frame is one size or the other, never in between.
        expect(slim.length + expanded.length).toBe(moves.length);
        // Out: the slim rail ends entirely past the edge (x = the edge, 1440).
        expect(Math.max(...slim.map((bounds) => bounds.x))).toBe(1440);
        // In: the expanded rail starts there too and is revealed from the wall.
        expect(expanded[0]!.x).toBe(1440);
        expect(rail.bounds.x).toBe(1160);
        expect(rail.setOpacity).not.toHaveBeenCalled();
      });
    });

    it("keeps the first seat and plain height changes instant", () => {
      const controller = make();
      controller.setRailSize({ width: 60, height: 400 });
      expect(rail.setOpacity).not.toHaveBeenCalled();
      later();

      controller.setRailSize({ width: 60, height: 460 });

      expect(rail.setOpacity).not.toHaveBeenCalled();
      expect(rail.bounds.height).toBe(460);
    });

    it("is instant on Linux, where window opacity does nothing", () => {
      const controller = make("linux");
      controller.setRailSize({ width: 60, height: 400 });
      later();

      controller.setRailSize({ width: 280, height: 620 });

      expect(rail.setOpacity).not.toHaveBeenCalled();
      expect(rail.bounds.width).toBe(280);
    });
  });

  describe("expanded rail placement", () => {
    it("grows around the slim rail's middle instead of only downward", () => {
      railStore.remember("1", { side: "right", y: 250 });
      const controller = make();
      controller.setRailSize({ width: 60, height: 400 });
      const slim = rail.getBounds();

      controller.setRailSize({ width: 280, height: 600 });
      for (let t = 0; t < 600; t += RAIL_SWAP.frameMs) later(RAIL_SWAP.frameMs);

      const middle = (bounds: Rect) => bounds.y + bounds.height / 2;
      expect(rail.bounds.y).toBeLessThan(slim.y);
      expect(Math.abs(middle(rail.bounds) - middle(slim))).toBeLessThanOrEqual(1);
    });

    it("keeps clear of the bottom of the work area", () => {
      railStore.remember("1", { side: "right", y: 700 });
      const controller = make();
      controller.setRailSize({ width: 280, height: 600 });

      expect(rail.bounds.y + rail.bounds.height).toBeLessThanOrEqual(
        MAIN.workArea.y + MAIN.workArea.height - 16,
      );
    });
  });

  it("seats the rail flush right on the primary display, 70px down, and docks the panel beside it", () => {
    const controller = make();
    controller.setRailSize({ width: 280, height: 500 });

    // 70px down is the slim rail's top; the expanded one (80px taller than the
    // 420px slim default) grows around its middle, 40px higher.
    expect(rail.bounds).toEqual({ x: 1160, y: 55, width: 280, height: 500 });
    expect(panel.bounds).toEqual({ x: 1160 - 12 - 580, y: 55, width: 580, height: 620 });
  });

  it("makes the panel follow the rail when it goes from slim to expanded", () => {
    const controller = make();
    controller.setRailSize({ width: 60, height: 400 });
    expect(panel.bounds.x + panel.bounds.width + 12).toBe(1380);

    controller.setRailSize({ width: 280, height: 500 });
    for (let t = 0; t < 400; t += RAIL_SWAP.frameMs) later(RAIL_SWAP.frameMs);
    expect(panel.bounds.x + panel.bounds.width + 12).toBe(1160);
  });

  describe("dragging the rail", () => {
    it("snaps it to the nearest edge after the drag settles, keeping its y, and remembers that for the display", () => {
      const controller = make();
      controller.setRailSize({ width: 280, height: 500 });
      later();

      rail.drag(200, 300);
      expect(rail.bounds.x).toBe(200); // still mid-drag: nothing snaps until the person lets go
      later(400);

      expect(rail.bounds).toEqual({ x: 0, y: 300, width: 280, height: 500 });
      // Remembered as the slim rail's top: the expanded rail sits 40px above it.
      expect(railStore.placementFor("1")).toEqual({ side: "left", y: 315 });
      expect(sides.at(-1)).toBe("left");
      expect(controller.side).toBe("left");
    });

    it("snaps at once on Windows, where `moved` fires when the drag ends", () => {
      const controller = make("win32");
      controller.setRailSize({ width: 60, height: 400 });
      later();

      rail.drag(900, 200);

      expect(rail.bounds.x).toBe(0 + 1440 - 60);
    });

    it("lives on the display where it was dropped, and stays there", () => {
      const controller = make();
      controller.setRailSize({ width: 280, height: 500 });
      later();

      rail.drag(3000, 200);
      later(400);

      expect(railStore.get().active).toBe("2");
      expect(rail.bounds.x).toBe(1440 + 1920 - 280);
      controller.apply();
      expect(rail.bounds.x).toBe(1440 + 1920 - 280);
    });

    it("never takes its own seating for a drag", () => {
      const controller = make();
      controller.setRailSize({ width: 280, height: 500 });
      later(5000);

      expect(railStore.get().active).toBeNull(); // nothing was remembered: nobody dragged
    });
  });

  describe("the panel following the rail", () => {
    it("follows an edge switch", () => {
      const controller = make();
      controller.setRailSize({ width: 280, height: 500 });
      later();

      place(controller, { side: "left" });

      expect(rail.bounds.x).toBe(0);
      expect(panel.bounds.x).toBe(280 + 12);
    });

    it("follows a y change", () => {
      const controller = make();
      controller.setRailSize({ width: 280, height: 500 });
      later();

      place(controller, { y: railStore.placementFor("1").y + 88 });

      expect(rail.bounds.y).toBe(55 + 88);
      expect(panel.bounds.y).toBe(rail.bounds.y);
    });

    it("marks itself moved the moment the person moves it, and persists that", () => {
      const controller = make();
      controller.setRailSize({ width: 280, height: 500 });
      later();

      panel.drag(40, 130);

      expect(controller.panelMoved).toBe(true);
      expect(moved).toEqual([true]);
      expect(panelStore.get().moved).toBe(true);
    });

    it("stops following once moved: edge, y and width changes leave it where it is", () => {
      const controller = make();
      controller.setRailSize({ width: 280, height: 500 });
      later();
      panel.drag(40, 130);
      const before = { ...panel.bounds };

      place(controller, { side: "left" });
      place(controller, { y: railStore.placementFor("1").y + 88 });
      controller.setRailSize({ width: 60, height: 400 });

      expect(panel.bounds).toEqual(before);
    });

    it("comes back beside the rail on request, and follows again", () => {
      const controller = make();
      controller.setRailSize({ width: 280, height: 500 });
      later();
      panel.drag(40, 130);

      controller.returnPanelToRail();

      expect(controller.panelMoved).toBe(false);
      expect(moved).toEqual([true, false]);
      expect(panelStore.get().moved).toBeUndefined();
      expect(panel.bounds.x + panel.bounds.width + 12).toBe(rail.bounds.x);

      later();
      place(controller, { side: "left" });
      expect(panel.bounds.x).toBe(280 + 12);
    });

    it("remembers it was moved across a restart, so hide/show keeps it where it was left", () => {
      const first = make();
      first.setRailSize({ width: 280, height: 500 });
      later();
      panel.drag(40, 130);

      const restarted = createRailController({
        rail,
        panel,
        railStore,
        panelStore: new OverlayWindowStateStore(join(dir, "panel.json"), PANEL_DEFAULT_SIZE),
        screen,
        platform: "darwin",
        onSideChanged: () => {},
        onPanelMovedChanged: () => {},
        now: () => clock,
      });

      expect(restarted.panelMoved).toBe(true);
      restarted.setRailSize({ width: 60, height: 400 });
      expect(panel.bounds.x).toBe(40);
    });
  });

  describe("displays", () => {
    it("never moves the rail because the screenshot display changed — nothing in this module reads it", () => {
      const controller = make();
      controller.setRailSize({ width: 280, height: 500 });
      const before = { ...rail.bounds };

      // Capture display selection is a renderer/capture concern; the controller's
      // only inputs are layout, drags and display events.
      controller.apply();

      expect(rail.bounds).toEqual(before);
    });

    it("moves to the primary display at its remembered placement when its display is unplugged", () => {
      const controller = make();
      controller.setRailSize({ width: 280, height: 500 });
      later();
      railStore.remember("1", { side: "left", y: 120 });
      rail.drag(3000, 200);
      later(400);
      expect(rail.bounds.x).toBeGreaterThanOrEqual(1440);

      screen.displays = [MAIN];
      controller.apply();

      expect(rail.bounds).toEqual({ x: 0, y: 105, width: 280, height: 500 });
    });

    it("goes home when the display it lives on is plugged back in", () => {
      const controller = make();
      controller.setRailSize({ width: 280, height: 500 });
      later();
      rail.drag(3000, 200);
      later(400);
      screen.displays = [MAIN];
      controller.apply();

      screen.displays = [MAIN, SECOND];
      controller.apply();

      expect(rail.bounds.x).toBe(1440 + 1920 - 280);
    });

    it("rescues a hand-placed panel whose display is gone", () => {
      const controller = make();
      controller.setRailSize({ width: 280, height: 500 });
      later();
      panel.drag(2000, 300);
      later();

      screen.displays = [MAIN];
      controller.apply();

      expect(panel.bounds.x).toBeLessThan(1440);
      expect(controller.panelMoved).toBe(true);
    });
  });
});

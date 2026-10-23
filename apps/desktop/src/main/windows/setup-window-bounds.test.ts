import { describe, expect, it, vi } from "vitest";
import {
  createMainWindowModeController,
  setupWindowBounds,
  type MainWindowModeTarget,
  type Rect,
} from "./setup-window-bounds";

describe("setupWindowBounds", () => {
  it("centres 960x680 on the work area", () => {
    expect(setupWindowBounds({ x: 0, y: 0, width: 1920, height: 1080 })).toEqual({
      x: 480,
      y: 200,
      width: 960,
      height: 680,
    });
  });

  it("respects the work area's offset (menu bar, second display)", () => {
    expect(setupWindowBounds({ x: 1920, y: 25, width: 1600, height: 875 })).toEqual({
      x: 2240,
      y: 123,
      width: 960,
      height: 680,
    });
  });

  it("clamps to a work area smaller than the setup size", () => {
    expect(setupWindowBounds({ x: 0, y: 25, width: 800, height: 600 })).toEqual({
      x: 0,
      y: 25,
      width: 800,
      height: 600,
    });
  });
});

function fakeTarget(initial: Rect, workArea: Rect) {
  let bounds = initial;
  const calls: string[] = [];
  const target: MainWindowModeTarget = {
    getBounds: () => bounds,
    getWorkArea: () => workArea,
    setBounds: (b) => {
      bounds = b;
      calls.push("bounds");
    },
    setMinimumSize: vi.fn((w: number, h: number) => calls.push(`min ${w}x${h}`)),
    setResizable: vi.fn((r: boolean) => calls.push(`resizable ${r}`)),
  };
  return { target, calls, bounds: () => bounds };
}

describe("createMainWindowModeController", () => {
  const original = { x: 100, y: 50, width: 1300, height: 900 };
  const workArea = { x: 0, y: 0, width: 1920, height: 1080 };
  const min = { width: 1100, height: 720 };

  it("enters setup: lowers the minimum, sets centred bounds, locks resizing", () => {
    const f = fakeTarget(original, workArea);
    const c = createMainWindowModeController(f.target, min);
    c.setMode("setup");
    expect(f.calls).toEqual(["min 960x680", "bounds", "resizable false"]);
    expect(f.bounds()).toEqual({ x: 480, y: 200, width: 960, height: 680 });
    expect(c.isSetup()).toBe(true);
  });

  it("leaves setup: restores resizing, minimum size and the previous bounds", () => {
    const f = fakeTarget(original, workArea);
    const c = createMainWindowModeController(f.target, min);
    c.setMode("setup");
    f.calls.length = 0;
    c.setMode("app");
    expect(f.calls).toEqual(["resizable true", "min 1100x720", "bounds"]);
    expect(f.bounds()).toEqual(original);
    expect(c.isSetup()).toBe(false);
  });

  it("does not remember the setup bounds when setup is requested twice", () => {
    const f = fakeTarget(original, workArea);
    const c = createMainWindowModeController(f.target, min);
    c.setMode("setup");
    c.setMode("setup");
    c.setMode("app");
    expect(f.bounds()).toEqual(original);
  });

  it("ignores app mode when not in setup", () => {
    const f = fakeTarget(original, workArea);
    createMainWindowModeController(f.target, min).setMode("app");
    expect(f.calls).toEqual([]);
  });

  describe("while hidden from screen share (issue #279)", () => {
    it("locks resizing when the app becomes hidden and restores it when visible", () => {
      const f = fakeTarget(original, workArea);
      const c = createMainWindowModeController(f.target, min);
      c.setCaptureHidden(true);
      c.setCaptureHidden(false);
      expect(f.calls).toEqual(["resizable false", "resizable true"]);
    });

    it("stays locked after leaving setup while hidden", () => {
      const f = fakeTarget(original, workArea);
      const c = createMainWindowModeController(f.target, min);
      c.setCaptureHidden(true);
      c.setMode("setup");
      f.calls.length = 0;
      c.setMode("app");
      expect(f.calls).toEqual(["resizable false", "min 1100x720", "bounds"]);
      expect(f.bounds()).toEqual(original);
    });

    it("stays locked in setup when the app becomes visible", () => {
      const f = fakeTarget(original, workArea);
      const c = createMainWindowModeController(f.target, min);
      c.setMode("setup");
      f.calls.length = 0;
      c.setCaptureHidden(true);
      c.setCaptureHidden(false);
      expect(f.calls).toEqual(["resizable false", "resizable false"]);
    });

    it("becomes resizable again only once it is both visible and out of setup", () => {
      const f = fakeTarget(original, workArea);
      const c = createMainWindowModeController(f.target, min);
      c.setCaptureHidden(true);
      c.setMode("setup");
      c.setCaptureHidden(false);
      f.calls.length = 0;
      c.setMode("app");
      expect(f.calls).toEqual(["resizable true", "min 1100x720", "bounds"]);
    });
  });
});

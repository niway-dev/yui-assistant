import { describe, expect, it, vi } from "vitest";
import {
  applyPanelCaptureHidden,
  dockPanelBounds,
  PANEL_DEFAULT_SIZE,
  PANEL_GAP,
  PANEL_MIN_SIZE,
} from "./panel-window";

// Only the pure functions are tested here; loading the module must not need Electron.
vi.mock("electron", () => ({ app: {}, BrowserWindow: class {}, screen: {} }));

describe("the panel's sizes", () => {
  /**
   * Pinned because nothing else does. The default is what a person sees the
   * first time and the floor is what `BrowserWindow`'s `minWidth`/`minHeight`
   * enforce, so a silent edit to either changes the product without any test
   * noticing.
   */
  it("are the sizes the panel ships with", () => {
    expect(PANEL_DEFAULT_SIZE).toEqual({ width: 580, height: 620 });
    expect(PANEL_MIN_SIZE).toEqual({ width: 360, height: 320 });
    expect(PANEL_GAP).toBe(12);
  });
});

const WORK = { x: 0, y: 25, width: 1920, height: 1055 };

describe("dockPanelBounds", () => {
  it("docks beside a right-edge rail, toward the interior, top aligned, 12px away", () => {
    const rail = { x: 1640, y: 95, width: 280, height: 500 };
    expect(dockPanelBounds(rail, "right", WORK, PANEL_DEFAULT_SIZE)).toEqual({
      x: 1640 - 12 - 580,
      y: 95,
      width: 580,
      height: 620,
    });
  });

  it("docks beside a left-edge rail", () => {
    const rail = { x: 0, y: 95, width: 60, height: 400 };
    expect(dockPanelBounds(rail, "left", WORK, PANEL_DEFAULT_SIZE)).toEqual({
      x: 72,
      y: 95,
      width: 580,
      height: 620,
    });
  });

  /** The slim and expanded rail have different widths, and the panel follows the one it sits beside. */
  it("follows the rail's width when it goes from slim to expanded", () => {
    const slim = dockPanelBounds(
      { x: 1860, y: 95, width: 60, height: 400 },
      "right",
      WORK,
      PANEL_DEFAULT_SIZE,
    );
    const expanded = dockPanelBounds(
      { x: 1640, y: 95, width: 280, height: 500 },
      "right",
      WORK,
      PANEL_DEFAULT_SIZE,
    );
    expect(slim.x + slim.width + PANEL_GAP).toBe(1860);
    expect(expanded.x + expanded.width + PANEL_GAP).toBe(1640);
  });

  /** "Opens at the widest size that keeps the rail clear." */
  it("narrows to keep the rail clear on a small screen", () => {
    const laptop = { x: 0, y: 0, width: 800, height: 640 };
    const rail = { x: 540, y: 44, width: 260, height: 400 };
    const panel = dockPanelBounds(rail, "right", laptop, PANEL_DEFAULT_SIZE);

    expect(panel.width).toBe(540 - 12); // the room left of the rail, not the 580 it would like
    expect(panel.x + panel.width + PANEL_GAP).toBe(rail.x);
  });

  it("never goes below its own minimum width, even if that cannot clear the rail", () => {
    const tiny = { x: 0, y: 0, width: 500, height: 640 };
    const panel = dockPanelBounds(
      { x: 240, y: 0, width: 260, height: 400 },
      "right",
      tiny,
      PANEL_DEFAULT_SIZE,
    );
    expect(panel.width).toBe(PANEL_MIN_SIZE.width);
    expect(panel.x).toBeGreaterThanOrEqual(tiny.x);
  });

  it("stays inside the work area vertically, whatever the rail's y", () => {
    const rail = { x: 1860, y: 900, width: 60, height: 150 };
    const panel = dockPanelBounds(rail, "right", WORK, PANEL_DEFAULT_SIZE);
    expect(panel.y + panel.height).toBeLessThanOrEqual(WORK.y + WORK.height);
    expect(panel.y).toBeGreaterThanOrEqual(WORK.y);
  });

  it("is never taller than the work area", () => {
    const short = { x: 0, y: 0, width: 1920, height: 400 };
    expect(
      dockPanelBounds({ x: 1860, y: 0, width: 60, height: 300 }, "right", short, PANEL_DEFAULT_SIZE)
        .height,
    ).toBe(400);
  });

  it("honours a second display's own origin", () => {
    const second = { x: 1920, y: 0, width: 1920, height: 1080 };
    const rail = { x: 1920, y: 70, width: 280, height: 500 };
    const panel = dockPanelBounds(rail, "left", second, PANEL_DEFAULT_SIZE);
    expect(panel.x).toBe(1920 + 280 + 12);
  });
});

describe("applyPanelCaptureHidden", () => {
  /** Issue #279: an OS resize cursor on the panel's edges would show in a share while hidden. */
  it("locks resizing and drops the shadow while hidden, restores both when visible", () => {
    const target = { setResizable: vi.fn(), setHasShadow: vi.fn() };
    applyPanelCaptureHidden(target, true);
    expect(target.setResizable).toHaveBeenLastCalledWith(false);
    expect(target.setHasShadow).toHaveBeenLastCalledWith(false);
    applyPanelCaptureHidden(target, false);
    expect(target.setResizable).toHaveBeenLastCalledWith(true);
    expect(target.setHasShadow).toHaveBeenLastCalledWith(true);
  });
});

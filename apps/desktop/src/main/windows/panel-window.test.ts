import { describe, expect, it } from "vitest";
import { firstPanelPosition, PANEL_DEFAULT_SIZE, PANEL_MIN_SIZE } from "./panel-window";

describe("the panel's sizes", () => {
  /**
   * Pinned because nothing else does. The default is what a person sees the
   * first time and the floor is what `BrowserWindow`'s `minWidth`/`minHeight`
   * enforce, so a silent edit to either changes the product without any test
   * noticing.
   */
  it("are the sizes the panel ships with", () => {
    expect(PANEL_DEFAULT_SIZE).toEqual({ width: 680, height: 760 });
    expect(PANEL_MIN_SIZE).toEqual({ width: 360, height: 320 });
  });
});

describe("firstPanelPosition", () => {
  it("opens the panel to the right of the widget", () => {
    expect(
      firstPanelPosition(
        { x: 100, y: 200, width: 640, height: 72 },
        { x: 0, y: 0, width: 2560, height: 1400 },
        PANEL_DEFAULT_SIZE,
      ),
    ).toEqual({ x: 752, y: 200 }); // 100 + 640 + 12
  });

  it("pulls it back inside the work area when it would not fit to the right", () => {
    expect(
      firstPanelPosition(
        { x: 1800, y: 40, width: 640, height: 72 },
        { x: 0, y: 0, width: 2560, height: 1400 },
        PANEL_DEFAULT_SIZE,
      ),
    ).toEqual({ x: 1880, y: 40 }); // 2560 - 680
  });

  it("never places it above the work area's own origin", () => {
    expect(
      firstPanelPosition(
        { x: 0, y: 0, width: 640, height: 72 },
        { x: 0, y: 25, width: 1440, height: 875 },
        PANEL_DEFAULT_SIZE,
      ),
    ).toEqual({ x: 652, y: 25 });
  });
});

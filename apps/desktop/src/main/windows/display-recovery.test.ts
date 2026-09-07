import { describe, expect, it } from "vitest";
import { gatherLayout, isReachable, rehomeBounds, type Rect } from "./display-recovery";

const LAPTOP = { x: 0, y: 25, width: 1440, height: 875 };
const EXTERNAL = { x: 1440, y: 0, width: 2560, height: 1440 };

describe("isReachable", () => {
  it("calls a window on a connected display reachable", () => {
    expect(isReachable({ x: 1600, y: 100, width: 680, height: 760 }, [LAPTOP, EXTERNAL])).toBe(
      true,
    );
  });

  it("calls a window on a display that is gone unreachable", () => {
    expect(isReachable({ x: 1600, y: 100, width: 680, height: 760 }, [LAPTOP])).toBe(false);
  });

  it("calls a barely-peeking window unreachable, so a sliver is not treated as usable", () => {
    expect(isReachable({ x: 1430, y: 100, width: 680, height: 760 }, [LAPTOP], 80)).toBe(false);
  });
});

describe("rehomeBounds", () => {
  it("rehomes a stranded window centred on the fallback, keeping its size", () => {
    expect(rehomeBounds({ x: 1600, y: 100, width: 680, height: 760 }, LAPTOP)).toEqual({
      x: 380,
      y: 82,
      width: 680,
      height: 760,
    });
  });
});

/** The invariant `gatherLayout` exists to keep: the two windows never cover each other. */
function overlaps(a: Rect, b: Rect): boolean {
  return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
}

describe("gatherLayout", () => {
  const WIDGET = { width: 640, height: 72 };
  const PANEL = { width: 680, height: 760 };

  /**
   * The case that made this a function at all. Placing the two one at a time
   * — centre the widget, then put the panel beside it — consumed the room the
   * panel needed and clamped it back onto the widget, on exactly this work
   * area. 640 + 12 + 680 is 1332, which fits in 1440, so a row is possible
   * and the pair is centred as one.
   */
  it("lays the pair side by side, centred, when they fit across the work area", () => {
    const layout = gatherLayout(LAPTOP, WIDGET, PANEL);

    expect(layout.widget).toEqual({ x: 54, y: 426, width: 640, height: 72 });
    expect(layout.panel).toEqual({ x: 706, y: 82, width: 680, height: 760 });
    expect(overlaps(layout.widget, layout.panel)).toBe(false);
  });

  it("stacks them when a row cannot fit, rather than clamping one onto the other", () => {
    const narrow: Rect = { x: 0, y: 25, width: 800, height: 875 };

    const layout = gatherLayout(narrow, WIDGET, PANEL);

    expect(layout.widget).toEqual({ x: 80, y: 40, width: 640, height: 72 });
    expect(layout.panel).toEqual({ x: 60, y: 124, width: 680, height: 760 });
    expect(overlaps(layout.widget, layout.panel)).toBe(false);
  });

  it("keeps both windows inside the work area on every display it is given", () => {
    for (const workArea of [LAPTOP, EXTERNAL, { x: 0, y: 25, width: 800, height: 875 }]) {
      const layout = gatherLayout(workArea, WIDGET, PANEL);
      for (const bounds of [layout.widget, layout.panel]) {
        expect(bounds.x).toBeGreaterThanOrEqual(workArea.x);
        expect(bounds.y).toBeGreaterThanOrEqual(workArea.y);
        expect(bounds.x + bounds.width).toBeLessThanOrEqual(workArea.x + workArea.width);
      }
      expect(overlaps(layout.widget, layout.panel)).toBe(false);
    }
  });
});

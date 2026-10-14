import { describe, expect, it } from "vitest";
import {
  resolveSessionWindowSize,
  SESSION_WINDOW_FLOOR,
  SESSION_WINDOW_SIZES,
} from "./session-window-layout";

describe("resolveSessionWindowSize", () => {
  it("slim: 60 wide, not resizable, at its fallback height until measured", () => {
    expect(resolveSessionWindowSize({ widget: "collapsed" })).toEqual({
      width: 60,
      height: SESSION_WINDOW_SIZES.collapsed.height,
      resizable: false,
    });
  });

  it("expanded: 280 wide, not resizable, at its fallback height until measured", () => {
    expect(resolveSessionWindowSize({ widget: "expanded" })).toEqual({
      width: 280,
      height: SESSION_WINDOW_SIZES.expanded.height,
      resizable: false,
    });
  });

  /** The person never resizes the rail: its size is its state's and its content's. */
  it("never reports a resizable window, whatever the state", () => {
    for (const widget of ["collapsed", "expanded"] as const) {
      expect(resolveSessionWindowSize({ widget }).resizable).toBe(false);
      expect(resolveSessionWindowSize({ widget, contentHeight: 300 }).resizable).toBe(false);
    }
  });

  it("the floor is no larger than the narrowest rail, or setSize would be clamped silently", () => {
    expect(SESSION_WINDOW_FLOOR.width).toBe(60);
  });
});

describe("resolveSessionWindowSize — the measured content height", () => {
  it("uses the reported height in the expanded state", () => {
    expect(resolveSessionWindowSize({ widget: "expanded", contentHeight: 412 })).toEqual({
      width: 280,
      height: 412,
      resizable: false,
    });
  });

  /** Slim is content-sized too now, not a fixed row. */
  it("uses the reported height in the slim state", () => {
    expect(resolveSessionWindowSize({ widget: "collapsed", contentHeight: 388 })).toEqual({
      width: 60,
      height: 388,
      resizable: false,
    });
  });

  /** The work area is the ceiling, and it is applied where displays are known (`resolveRailBounds`). */
  it("does not cap the height itself", () => {
    expect(resolveSessionWindowSize({ widget: "expanded", contentHeight: 2000 }).height).toBe(2000);
  });

  it("never reports below the floor the window enforces", () => {
    expect(resolveSessionWindowSize({ widget: "expanded", contentHeight: 4 }).height).toBe(
      SESSION_WINDOW_FLOOR.height,
    );
  });

  it("rounds a fractional measurement", () => {
    expect(resolveSessionWindowSize({ widget: "expanded", contentHeight: 411.6 }).height).toBe(412);
  });
});

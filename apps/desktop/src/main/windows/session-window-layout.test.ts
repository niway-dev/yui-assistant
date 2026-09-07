import { describe, expect, it } from "vitest";
import { MIN_WINDOW_SIZE } from "../overlay/overlay-window-state";
import { resolveSessionWindowSize, SESSION_WINDOW_SIZES } from "./session-window-layout";

describe("resolveSessionWindowSize", () => {
  it("collapsed: the widget's fixed collapsed size, not resizable", () => {
    expect(resolveSessionWindowSize({ widget: "collapsed" })).toEqual({
      width: 640,
      height: 72,
      resizable: false,
    });
  });

  it("expanded: the widget's fixed expanded size, not resizable", () => {
    expect(resolveSessionWindowSize({ widget: "expanded" })).toEqual({
      width: 400,
      height: 560,
      resizable: false,
    });
  });

  it("collapsed size is never clamped to MIN_WINDOW_SIZE, even though 72 < 240", () => {
    const result = resolveSessionWindowSize({ widget: "collapsed" });
    expect(result.height).toBe(72);
    expect(result.height).toBeLessThan(MIN_WINDOW_SIZE.height);
  });

  /**
   * The person never resizes the widget window — its size is its state's
   * (spec "Position, size and persistence"). Nothing here consults a stored
   * size, so nothing here can hand back one.
   */
  it("never reports a resizable window, whatever the state", () => {
    for (const widget of ["collapsed", "expanded"] as const) {
      expect(resolveSessionWindowSize({ widget }).resizable).toBe(false);
      expect(resolveSessionWindowSize({ widget })).toMatchObject(SESSION_WINDOW_SIZES[widget]);
    }
  });
});

import { describe, expect, it } from "vitest";
import { MIN_WINDOW_SIZE } from "../overlay/overlay-window-state";
import { resolveSessionWindowSize, SESSION_WINDOW_SIZES } from "./session-window-layout";

describe("resolveSessionWindowSize", () => {
  it("collapsed, no panel: the widget's fixed collapsed size, not resizable", () => {
    expect(resolveSessionWindowSize({ widget: "collapsed", panel: false }, undefined)).toEqual({
      width: 640,
      height: 72,
      resizable: false,
    });
  });

  it("expanded, no panel: the widget's fixed expanded size, not resizable", () => {
    expect(resolveSessionWindowSize({ widget: "expanded", panel: false }, undefined)).toEqual({
      width: 400,
      height: 560,
      resizable: false,
    });
  });

  it("panel shown with a stored size: that size, resizable", () => {
    expect(
      resolveSessionWindowSize({ widget: "expanded", panel: true }, { width: 700, height: 820 }),
    ).toEqual({ width: 700, height: 820, resizable: true });
  });

  it("panel shown without a stored size: the panel default, resizable", () => {
    expect(resolveSessionWindowSize({ widget: "expanded", panel: true }, undefined)).toEqual({
      ...SESSION_WINDOW_SIZES.panelDefault,
      resizable: true,
    });
  });

  it("panel shown with a stored size below MIN_WINDOW_SIZE: raised to the floor", () => {
    expect(
      resolveSessionWindowSize({ widget: "expanded", panel: true }, { width: 300, height: 200 }),
    ).toEqual({ width: MIN_WINDOW_SIZE.width, height: MIN_WINDOW_SIZE.height, resizable: true });
  });

  it("collapsed size is never clamped to MIN_WINDOW_SIZE, even though 72 < 240", () => {
    const result = resolveSessionWindowSize({ widget: "collapsed", panel: false }, undefined);
    expect(result.height).toBe(72);
    expect(result.height).toBeLessThan(MIN_WINDOW_SIZE.height);
  });
});

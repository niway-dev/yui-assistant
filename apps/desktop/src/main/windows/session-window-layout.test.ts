import { describe, expect, it } from "vitest";
import { MIN_WINDOW_SIZE } from "../overlay/overlay-window-state";
import {
  resolveSessionWindowSize,
  SESSION_WINDOW_FLOOR,
  SESSION_WINDOW_SIZES,
} from "./session-window-layout";

describe("resolveSessionWindowSize", () => {
  /** The doc's 52px-tall bar, and the window is exactly the bar. */
  it("collapsed: the widget's fixed collapsed size, not resizable", () => {
    expect(resolveSessionWindowSize({ widget: "collapsed" })).toEqual({
      width: 420,
      height: 52,
      resizable: false,
    });
  });

  /** The doc's 272px-wide card, at the height its own content measures. */
  it("expanded: the widget's fixed expanded size, not resizable", () => {
    expect(resolveSessionWindowSize({ widget: "expanded" })).toEqual({
      width: 272,
      height: 358,
      resizable: false,
    });
  });

  it("collapsed size is never clamped to MIN_WINDOW_SIZE, even though 52 < 240", () => {
    const result = resolveSessionWindowSize({ widget: "collapsed" });
    expect(result.height).toBe(52);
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

/**
 * The expanded card's height is not a constant — a profile summary line, a
 * paused note and a pending warning each add a row — so the renderer measures
 * it and main sizes the window to what it reports.
 */
describe("resolveSessionWindowSize — the measured expanded height", () => {
  it("uses the reported height instead of the built-in one", () => {
    expect(resolveSessionWindowSize({ widget: "expanded", expandedHeight: 412 })).toEqual({
      width: 272,
      height: 412,
      resizable: false,
    });
  });

  /** No measurement yet, or none possible: the built-in size still has to be a sane one. */
  it("falls back to the built-in height when nothing was measured", () => {
    expect(resolveSessionWindowSize({ widget: "expanded" }).height).toBe(358);
  });

  /** A widget is a widget: a forty-item profile must not turn it into a full-height panel. */
  it("caps how tall the widget may grow", () => {
    expect(resolveSessionWindowSize({ widget: "expanded", expandedHeight: 2000 }).height).toBe(640);
  });

  /**
   * `BrowserWindow` enforces the floor anyway, and silently — so a nonsense
   * measurement would be clamped by the OS with nothing in the layout code to
   * say why the window is the wrong size.
   */
  it("never reports below the floor the window enforces", () => {
    expect(resolveSessionWindowSize({ widget: "expanded", expandedHeight: 4 }).height).toBe(
      SESSION_WINDOW_FLOOR.height,
    );
  });

  it("rounds a fractional measurement", () => {
    expect(resolveSessionWindowSize({ widget: "expanded", expandedHeight: 411.6 }).height).toBe(
      412,
    );
  });

  /** The collapsed bar is one fixed row: a height reported for the other state must not reach it. */
  it("ignores it while collapsed", () => {
    expect(resolveSessionWindowSize({ widget: "collapsed", expandedHeight: 500 })).toEqual({
      width: 420,
      height: 52,
      resizable: false,
    });
  });
});

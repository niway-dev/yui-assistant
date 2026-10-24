import { describe, expect, it } from "vitest";
import {
  barHeight,
  clampView,
  fitView,
  followPlayhead,
  laneTicks,
  msToX,
  peakBars,
  peaksByteLength,
  spanForZoom,
  spanPercent,
  xToMs,
  zoomForSpan,
  zoomViewAt,
} from "./lane-layout";

const HOUR = 3_600_000;

describe("view and zoom", () => {
  it("fits the whole call at zoom 0 and 30 s at zoom 1", () => {
    expect(spanForZoom(0, HOUR)).toBeCloseTo(HOUR);
    expect(spanForZoom(1, HOUR)).toBeCloseTo(30_000);
    expect(zoomForSpan(spanForZoom(0.37, HOUR), HOUR)).toBeCloseTo(0.37);
  });

  it("never zooms a 10 s call past its own length", () => {
    expect(spanForZoom(1, 10_000)).toBe(10_000);
    expect(zoomForSpan(10_000, 10_000)).toBe(0);
  });

  it("keeps the time under the cursor in place when zooming (⌥+wheel)", () => {
    const view = fitView(HOUR);
    const anchor = HOUR * 0.25;
    const zoomed = zoomViewAt(view, HOUR, 60_000, anchor);
    expect(zoomed.spanMs).toBe(60_000);
    expect((anchor - zoomed.startMs) / zoomed.spanMs).toBeCloseTo(0.25);
  });

  it("clamps a view inside the call", () => {
    expect(clampView({ startMs: -5_000, spanMs: 60_000 }, HOUR)).toEqual({
      startMs: 0,
      spanMs: 60_000,
    });
    expect(clampView({ startMs: HOUR, spanMs: 60_000 }, HOUR).startMs).toBe(HOUR - 60_000);
  });

  it("pages the view only when the playhead leaves it", () => {
    const view = { startMs: 0, spanMs: 60_000 };
    expect(followPlayhead(view, HOUR, 30_000)).toBe(view);
    expect(followPlayhead(view, HOUR, 90_000)).toEqual({ startMs: 84_000, spanMs: 60_000 });
  });
});

describe("pixels", () => {
  it("maps time to x and back", () => {
    const view = { startMs: 10_000, spanMs: 20_000 };
    expect(msToX(20_000, view, 400)).toBe(200);
    expect(xToMs(200, view, 400)).toBe(20_000);
    expect(xToMs(-50, view, 400)).toBe(10_000);
    expect(xToMs(9_999, view, 400)).toBe(30_000);
  });

  it("draws silence as a 2 px line and a full-scale peak to the lane's height minus padding", () => {
    expect(barHeight(0, 64)).toBe(2);
    expect(barHeight(127, 64)).toBe(58);
    expect(barHeight(-127, 64)).toBe(58);
  });

  it("takes each bar's loudest peak of its own track from interleaved peaks.bin", () => {
    // 4 windows of 20 ms, 2 tracks: me = 10, 127, 0, 0; them = 50, 50, 50, 50.
    const peaks = Int8Array.from([10, 50, 127, 50, 0, 50, 0, 50]);
    const view = { startMs: 0, spanMs: 80 };
    // 6 px wide = 2 columns of 3 px, each 40 ms = 2 windows.
    const me = peakBars(peaks, 2, 0, view, 6, 64, 40);
    expect(me.map((bar) => bar.height)).toEqual([58, 2]);
    expect(me.map((bar) => bar.past)).toEqual([true, true]);
    const them = peakBars(peaks, 2, 1, view, 6, 64, 0);
    expect(them.map((bar) => Math.round(bar.height))).toEqual([23, 23]);
    expect(them.map((bar) => bar.past)).toEqual([true, false]);
  });

  it("draws nothing past the end of the peaks file", () => {
    const bars = peakBars(
      Int8Array.from([127]),
      1,
      0,
      { startMs: 1_000, spanMs: 1_000 },
      30,
      64,
      0,
    );
    expect(bars.every((bar) => bar.height === 2)).toBe(true);
  });

  it("puts seven tick labels across six intervals", () => {
    const ticks = laneTicks({ startMs: 0, spanMs: 60_000 });
    expect(ticks).toHaveLength(7);
    expect(ticks[6]).toEqual({ ms: 60_000, fraction: 1 });
  });

  it("places a gap band in percent and drops one off screen", () => {
    const view = { startMs: 0, spanMs: 100_000 };
    expect(spanPercent(10_000, 30_000, view)).toEqual({ left: 10, width: 20 });
    expect(spanPercent(150_000, 160_000, view)).toBeNull();
    expect(spanPercent(-10_000, 5_000, view)).toEqual({ left: 0, width: 5 });
  });

  it("knows how many peak bytes a part holds", () => {
    expect(peaksByteLength(1_000, 2)).toBe(100);
    expect(peaksByteLength(1_010, 1)).toBe(51);
  });
});

/**
 * The waveform lanes' geometry, as pure functions: which slice of the call is
 * on screen (the view), where a time falls in pixels, how tall a peak's bar
 * is, and where the ticks go. The canvas only paints what these return, so
 * the math is tested here and the pixels are not (jsdom has no canvas).
 */
import { PEAKS_PER_SECOND } from "@shared/types";

/** The visible slice of the timeline, `sessionMs`. */
export interface LaneView {
  startMs: number;
  spanMs: number;
}

/** The narrowest view the zoom reaches: 30 s across the lane (design). */
export const MIN_VIEW_SPAN_MS = 30_000;
export const PEAK_WINDOW_MS = 1000 / PEAKS_PER_SECOND;
export const BAR_WIDTH_PX = 2;
export const BAR_GAP_PX = 1;

/** The whole call. */
export function fitView(durationMs: number): LaneView {
  return { startMs: 0, spanMs: Math.max(1, durationMs) };
}

function minSpan(durationMs: number): number {
  return Math.min(MIN_VIEW_SPAN_MS, Math.max(1, durationMs));
}

/** Zoom 0 = Fit, 1 = 30 s; logarithmic so each step of the slider feels the same. */
export function spanForZoom(zoom: number, durationMs: number): number {
  const z = Math.min(1, Math.max(0, zoom));
  const full = Math.max(1, durationMs);
  return full * Math.pow(minSpan(durationMs) / full, z);
}

export function zoomForSpan(spanMs: number, durationMs: number): number {
  const full = Math.max(1, durationMs);
  const narrow = minSpan(durationMs);
  if (narrow >= full) return 0;
  const z = Math.log(spanMs / full) / Math.log(narrow / full);
  return Math.min(1, Math.max(0, z));
}

/** A view clamped inside the call. */
export function clampView(view: LaneView, durationMs: number): LaneView {
  const full = Math.max(1, durationMs);
  const spanMs = Math.min(full, Math.max(minSpan(durationMs), view.spanMs));
  const startMs = Math.min(Math.max(0, view.startMs), full - spanMs);
  return { startMs, spanMs };
}

/**
 * A new span that keeps `anchorMs` under the same spot on screen: the cursor
 * for ⌥+wheel, the playhead for the slider.
 */
export function zoomViewAt(
  view: LaneView,
  durationMs: number,
  spanMs: number,
  anchorMs: number,
): LaneView {
  const fraction = view.spanMs > 0 ? (anchorMs - view.startMs) / view.spanMs : 0;
  const clampedFraction = Math.min(1, Math.max(0, fraction));
  return clampView({ startMs: anchorMs - clampedFraction * spanMs, spanMs }, durationMs);
}

/** One wheel notch's zoom factor; `deltaY > 0` (scroll down) zooms out. */
export function wheelSpan(spanMs: number, deltaY: number): number {
  return spanMs * Math.pow(1.0015, deltaY);
}

/** Pages the view when the playhead leaves it, keeping 10 % of context behind it. */
export function followPlayhead(view: LaneView, durationMs: number, positionMs: number): LaneView {
  if (positionMs >= view.startMs && positionMs <= view.startMs + view.spanMs) return view;
  return clampView({ startMs: positionMs - view.spanMs * 0.1, spanMs: view.spanMs }, durationMs);
}

export function msToX(ms: number, view: LaneView, widthPx: number): number {
  return ((ms - view.startMs) / view.spanMs) * widthPx;
}

/** Inverse of `msToX`, clamped to the view. */
export function xToMs(x: number, view: LaneView, widthPx: number): number {
  if (widthPx <= 0) return view.startMs;
  const fraction = Math.min(1, Math.max(0, x / widthPx));
  return view.startMs + fraction * view.spanMs;
}

/** A 0..127 peak as a bar height in a lane: at least 2 px so silence still reads as a line. */
export function barHeight(peak: number, laneHeightPx: number): number {
  const usable = Math.max(2, laneHeightPx - 6);
  return Math.max(2, (Math.min(127, Math.abs(peak)) / 127) * usable);
}

export interface PeakBar {
  x: number;
  height: number;
  /** Before the playhead: drawn brighter. */
  past: boolean;
}

/**
 * The bars one lane draws: one per `BAR_WIDTH_PX + BAR_GAP_PX` column, each the
 * loudest peak of `trackIndex` in its slice of the view. `peaks` is the
 * interleaved `peaks.bin` (byte `i * trackCount + trackIndex`).
 */
export function peakBars(
  peaks: Int8Array,
  trackCount: number,
  trackIndex: number,
  view: LaneView,
  widthPx: number,
  laneHeightPx: number,
  positionMs: number,
): PeakBar[] {
  if (trackCount <= 0 || widthPx <= 0) return [];
  const step = BAR_WIDTH_PX + BAR_GAP_PX;
  const columns = Math.floor(widthPx / step);
  const windows = Math.floor(peaks.length / trackCount);
  const bars: PeakBar[] = [];
  for (let column = 0; column < columns; column += 1) {
    const fromMs = view.startMs + (column * step * view.spanMs) / widthPx;
    const toMs = view.startMs + ((column + 1) * step * view.spanMs) / widthPx;
    const first = Math.floor(fromMs / PEAK_WINDOW_MS);
    const last = Math.max(first, Math.ceil(toMs / PEAK_WINDOW_MS) - 1);
    let peak = 0;
    for (let i = first; i <= last && i < windows; i += 1) {
      if (i < 0) continue;
      const value = Math.abs(peaks[i * trackCount + trackIndex] ?? 0);
      if (value > peak) peak = value;
    }
    bars.push({
      x: column * step,
      height: barHeight(peak, laneHeightPx),
      past: fromMs <= positionMs,
    });
  }
  return bars;
}

export interface LaneTick {
  ms: number;
  /** 0..1 across the lane. */
  fraction: number;
}

/** `count + 1` evenly spaced ticks across the view (design: six intervals). */
export function laneTicks(view: LaneView, count = 6): LaneTick[] {
  return Array.from({ length: count + 1 }, (_, i) => ({
    ms: view.startMs + (view.spanMs * i) / count,
    fraction: i / count,
  }));
}

/** A span's position as CSS percentages of the lane, or `null` when it is off screen. */
export function spanPercent(
  startMs: number,
  endMs: number,
  view: LaneView,
): { left: number; width: number } | null {
  const viewEnd = view.startMs + view.spanMs;
  if (endMs <= view.startMs || startMs >= viewEnd) return null;
  const from = Math.max(startMs, view.startMs);
  const to = Math.min(endMs, viewEnd);
  return {
    left: ((from - view.startMs) / view.spanMs) * 100,
    width: ((to - from) / view.spanMs) * 100,
  };
}

/** How many bytes `peaks.bin` holds for a part of `durationMs` with `trackCount` tracks. */
export function peaksByteLength(durationMs: number, trackCount: number): number {
  return Math.ceil(Math.max(0, durationMs) / PEAK_WINDOW_MS) * trackCount;
}

import { describe, expect, it } from "vitest";
import {
  clampPositionMs,
  ctxTimeForMs,
  derivePositionMs,
  hasEnded,
  loopWrapTarget,
  normaliseLoop,
  prerollStartMs,
} from "./timeline";

describe("derivePositionMs", () => {
  const anchor = { anchorCtx: 10, anchorMs: 5_000, rate: 1 };

  it("follows the audio clock from the anchor", () => {
    expect(derivePositionMs(anchor, 12.5, 60_000)).toBe(7_500);
  });

  it("holds at the anchor during the start lead instead of running backwards", () => {
    expect(derivePositionMs(anchor, 9.98, 60_000)).toBe(5_000);
  });

  it("advances twice as fast at 2x", () => {
    expect(derivePositionMs({ ...anchor, rate: 2 }, 11, 60_000)).toBe(7_000);
  });

  it("never reports a position past the end of the part", () => {
    expect(derivePositionMs(anchor, 100, 60_000)).toBe(60_000);
  });
});

describe("ctxTimeForMs", () => {
  it("maps sessionMs back onto the context clock, scaled by the rate", () => {
    expect(ctxTimeForMs({ anchorCtx: 10, anchorMs: 5_000, rate: 2 }, 7_000)).toBe(11);
  });
});

describe("loopWrapTarget", () => {
  it("jumps back to the loop start once the playhead reaches the end", () => {
    expect(loopWrapTarget(3_000, [2_000, 3_000])).toBe(2_000);
    expect(loopWrapTarget(3_400, [2_000, 3_000])).toBe(2_000);
  });

  it("does nothing inside the loop or without one", () => {
    expect(loopWrapTarget(2_999, [2_000, 3_000])).toBeNull();
    expect(loopWrapTarget(9_000, null)).toBeNull();
  });
});

describe("hasEnded", () => {
  it("ends at the duration, and never for an empty part", () => {
    expect(hasEnded(60_000, 60_000)).toBe(true);
    expect(hasEnded(59_999, 60_000)).toBe(false);
    expect(hasEnded(0, 0)).toBe(false);
  });
});

describe("prerollStartMs", () => {
  it("starts 80 ms early on the 20 ms frame grid so Opus converges before the target", () => {
    expect(prerollStartMs(5_000)).toBe(4_920);
    expect(prerollStartMs(5_013)).toBe(4_920);
    expect(prerollStartMs(5_021)).toBe(4_940);
  });

  it("never asks for a negative start", () => {
    expect(prerollStartMs(30)).toBe(0);
  });
});

describe("clampPositionMs and normaliseLoop", () => {
  it("clamps seeks into the part", () => {
    expect(clampPositionMs(-5, 1_000)).toBe(0);
    expect(clampPositionMs(5_000, 1_000)).toBe(1_000);
    expect(clampPositionMs(Number.NaN, 1_000)).toBe(0);
  });

  it("orders, clamps and drops empty loops", () => {
    expect(normaliseLoop([3_000, 1_000], 10_000)).toEqual([1_000, 3_000]);
    expect(normaliseLoop([9_000, 20_000], 10_000)).toEqual([9_000, 10_000]);
    expect(normaliseLoop([2_000, 2_000], 10_000)).toBeNull();
  });
});

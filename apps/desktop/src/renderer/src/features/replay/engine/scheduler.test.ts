import { describe, expect, it } from "vitest";
import { needsDecode, planBlockStart, retainedBlocks } from "./scheduler";

const anchor = { anchorCtx: 10, anchorMs: 5_000, rate: 1 };

describe("planBlockStart", () => {
  it("starts a future block at its own time on the shared anchor", () => {
    expect(planBlockStart({ startMs: 6_000, durationMs: 1_000 }, anchor, 10)).toEqual({
      when: 11,
      offsetS: 0,
      durationS: null,
    });
  });

  it("starts a pre-roll block at the anchor with an offset to the target", () => {
    expect(planBlockStart({ startMs: 4_920, durationMs: 1_000 }, anchor, 10)).toEqual({
      when: 10,
      offsetS: 0.08,
      durationS: null,
    });
  });

  it("skips the part of a late block that should already have played", () => {
    const plan = planBlockStart({ startMs: 5_000, durationMs: 1_000 }, anchor, 10.25);
    expect(plan?.when).toBeCloseTo(10.25);
    expect(plan?.offsetS).toBeCloseTo(0.25);
  });

  it("compresses the schedule at 2x and keeps the offset in buffer seconds", () => {
    const fast = { ...anchor, rate: 2 };
    expect(planBlockStart({ startMs: 7_000, durationMs: 1_000 }, fast, 10)?.when).toBe(11);
    expect(planBlockStart({ startMs: 4_000, durationMs: 2_000 }, fast, 10)?.offsetS).toBe(1);
  });

  it("trims the tail at a loop end so nothing past it is heard", () => {
    expect(planBlockStart({ startMs: 5_000, durationMs: 1_000 }, anchor, 10, 5_400)).toEqual({
      when: 10,
      offsetS: 0,
      durationS: 0.4,
    });
  });

  it("returns null for a block that is entirely behind the playhead or past the stop", () => {
    expect(planBlockStart({ startMs: 3_000, durationMs: 1_000 }, anchor, 10)).toBeNull();
    expect(planBlockStart({ startMs: 6_000, durationMs: 1_000 }, anchor, 10, 6_000)).toBeNull();
  });
});

describe("needsDecode and retainedBlocks", () => {
  it("decodes until the lookahead is covered", () => {
    expect(needsDecode(7_999, 5_000, 3_000)).toBe(true);
    expect(needsDecode(8_000, 5_000, 3_000)).toBe(false);
  });

  it("releases blocks that have fully played", () => {
    const blocks = [
      { startMs: 3_000, durationMs: 1_000 },
      { startMs: 4_000, durationMs: 1_000 },
      { startMs: 5_000, durationMs: 1_000 },
    ];
    expect(retainedBlocks(blocks, 5_000)).toEqual([{ startMs: 5_000, durationMs: 1_000 }]);
    expect(retainedBlocks(blocks, 4_500)).toHaveLength(2);
  });
});

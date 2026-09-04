import { describe, expect, it } from "vitest";
import {
  DEFAULT_LEVEL_METER_CONFIG,
  createLevelMeterState,
  pushLevelSample,
  readLevel,
  type LevelMeterConfig,
} from "./level-meter";

describe("createLevelMeterState", () => {
  it("starts at level 0", () => {
    expect(createLevelMeterState()).toEqual({ level: 0, lastUpdatedAtMs: 0 });
  });
});

describe("pushLevelSample", () => {
  it("sets the level directly to the sampled value, ignoring any prior state", () => {
    const state = createLevelMeterState();
    const next = pushLevelSample(state, 0.42, 1000);
    expect(next).toEqual({ level: 0.42, lastUpdatedAtMs: 1000 });
  });

  it("clamps a negative reading to 0", () => {
    const next = pushLevelSample(createLevelMeterState(), -0.1, 1000);
    expect(next.level).toBe(0);
  });

  it("does not mutate the state passed in", () => {
    const state = createLevelMeterState();
    pushLevelSample(state, 0.9, 500);
    expect(state).toEqual({ level: 0, lastUpdatedAtMs: 0 });
  });
});

describe("readLevel", () => {
  it("returns the just-pushed level when queried at the same timestamp", () => {
    const state = pushLevelSample(createLevelMeterState(), 0.8, 1000);
    expect(readLevel(state, 1000)).toBe(0.8);
  });

  it("returns the full level for any query before or at the last sample time", () => {
    const state = pushLevelSample(createLevelMeterState(), 0.8, 1000);
    expect(readLevel(state, 999)).toBe(0.8); // clamps "clock went backwards" to zero elapsed
  });

  it("decays linearly toward zero as time passes with no new sample", () => {
    const config: LevelMeterConfig = { decayToZeroMs: 400 };
    const state = pushLevelSample(createLevelMeterState(), 1.0, 1000);
    expect(readLevel(state, 1100, config)).toBeCloseTo(0.75, 10); // 100/400 elapsed -> 75% remains
    expect(readLevel(state, 1200, config)).toBeCloseTo(0.5, 10);
    expect(readLevel(state, 1300, config)).toBeCloseTo(0.25, 10);
  });

  it("reaches exactly 0 once decayToZeroMs has fully elapsed", () => {
    const config: LevelMeterConfig = { decayToZeroMs: 400 };
    const state = pushLevelSample(createLevelMeterState(), 1.0, 1000);
    expect(readLevel(state, 1400, config)).toBe(0);
  });

  it("stays exactly 0 well after decayToZeroMs has elapsed — a stopped channel never re-appears on its own", () => {
    const config: LevelMeterConfig = { decayToZeroMs: 400 };
    const state = pushLevelSample(createLevelMeterState(), 1.0, 1000);
    expect(readLevel(state, 10_000, config)).toBe(0);
  });

  it("uses the default 400ms decay window when no config is given", () => {
    const state = pushLevelSample(createLevelMeterState(), 1.0, 1000);
    expect(readLevel(state, 1000 + DEFAULT_LEVEL_METER_CONFIG.decayToZeroMs - 1)).toBeGreaterThan(
      0,
    );
    expect(readLevel(state, 1000 + DEFAULT_LEVEL_METER_CONFIG.decayToZeroMs)).toBe(0);
  });

  it("a fresh sample after decay has already started resets to the new value immediately, with no residual blending", () => {
    const config: LevelMeterConfig = { decayToZeroMs: 400 };
    let state = pushLevelSample(createLevelMeterState(), 1.0, 1000);
    expect(readLevel(state, 1200, config)).toBeCloseTo(0.5, 10); // mid-decay

    state = pushLevelSample(state, 0.3, 1200); // a fresh, quieter real reading arrives
    expect(readLevel(state, 1200, config)).toBe(0.3); // not blended with the 0.5 decay value
    // Decays again from the NEW baseline (0.3) starting at t=1200, not from the
    // original t=1000 push — 100ms of 400ms elapsed since the fresh sample -> 75% remains.
    expect(readLevel(state, 1300, config)).toBeCloseTo(0.225, 10);
  });

  it("a stopped channel genuinely falls to zero, not just to some smaller frozen value", () => {
    // The behaviour this module exists for: repeatedly querying with no new
    // pushLevelSample call must trend toward 0, never plateau above it.
    const config: LevelMeterConfig = { decayToZeroMs: 400 };
    const state = pushLevelSample(createLevelMeterState(), 0.9, 0);
    const readings = [0, 100, 200, 300, 400, 500].map((t) => readLevel(state, t, config));
    expect(readings).toEqual([0.9, 0.675, 0.45, 0.225, 0, 0]);
    for (let i = 1; i < readings.length; i += 1) {
      expect(readings[i]!).toBeLessThanOrEqual(readings[i - 1]!);
    }
  });
});

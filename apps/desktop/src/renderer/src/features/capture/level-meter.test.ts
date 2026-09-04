import { describe, expect, it } from "vitest";
import { computeMeterLevel, computeRmsLevel } from "./level-meter";

describe("computeRmsLevel", () => {
  it("is 0 for pure digital silence", () => {
    expect(computeRmsLevel(new Float32Array(512))).toBe(0);
  });

  it("is 0 for an empty buffer", () => {
    expect(computeRmsLevel(new Float32Array(0))).toBe(0);
  });

  it("is 1 for a full-scale square wave (every sample at +/-1)", () => {
    const samples = new Float32Array(8).map((_, i) => (i % 2 === 0 ? 1 : -1));
    expect(computeRmsLevel(samples)).toBe(1);
  });

  it("computes the textbook RMS for a known buffer", () => {
    // RMS of [0.6, 0.8, -0.6, -0.8] = sqrt((0.36+0.64+0.36+0.64)/4) = sqrt(0.5).
    const samples = new Float32Array([0.6, 0.8, -0.6, -0.8]);
    // `precision: 6` — Float32Array's own 32-bit precision (not Float64)
    // means the raw values already lose a little accuracy, so a 10-digit
    // comparison is stricter than the input type can represent.
    expect(computeRmsLevel(samples)).toBeCloseTo(Math.sqrt(0.5), 6);
  });

  it("clamps to [0, 1] even if a caller hands in out-of-range samples", () => {
    expect(computeRmsLevel(new Float32Array([5, 5, 5, 5]))).toBe(1);
  });

  it("accepts a plain array, not just a typed array", () => {
    expect(computeRmsLevel([1, -1, 1, -1])).toBe(1);
  });
});

describe("computeMeterLevel", () => {
  it("is 0 for silence, same as the raw RMS", () => {
    expect(computeMeterLevel(new Float32Array(256))).toBe(0);
  });

  it("amplifies a quiet, real-speech-scale signal into a visible level", () => {
    const quiet = new Float32Array(256).fill(0.05);
    const raw = computeRmsLevel(quiet);
    const meter = computeMeterLevel(quiet);
    expect(meter).toBeGreaterThan(raw);
  });

  it("never exceeds 1 even after amplification", () => {
    const loud = new Float32Array(256).fill(0.9);
    expect(computeMeterLevel(loud)).toBe(1);
  });
});

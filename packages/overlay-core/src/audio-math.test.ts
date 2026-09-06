import { describe, expect, it } from "vitest";
import { computeRms, downmixToMono, floatTo16BitPcm, rmsToDbfs } from "./audio-math";

describe("computeRms", () => {
  it("returns 0 for an empty buffer", () => {
    expect(computeRms(new Float32Array([]))).toBe(0);
  });

  it("returns 0 for pure digital silence", () => {
    expect(computeRms(new Float32Array(100))).toBe(0);
  });

  it("returns the constant magnitude for a DC buffer", () => {
    expect(computeRms(new Float32Array([0.5, 0.5, 0.5, 0.5]))).toBeCloseTo(0.5, 10);
  });

  it("is sign-independent (RMS of -0.5 equals RMS of 0.5)", () => {
    expect(computeRms(new Float32Array([-0.5, -0.5]))).toBeCloseTo(0.5, 10);
  });

  it("matches the textbook formula for a small worked example", () => {
    // sqrt((1^2 + (-1)^2 + 0^2) / 3) = sqrt(2/3)
    const result = computeRms(new Float32Array([1, -1, 0]));
    expect(result).toBeCloseTo(Math.sqrt(2 / 3), 10);
  });

  it("returns ~0.7071 (1/sqrt(2)) for a full-scale sine wave, the standard reference figure", () => {
    const sampleRate = 48000;
    const frequencyHz = 440;
    const durationSamples = 4800; // several full periods
    const samples = new Float32Array(durationSamples);
    for (let i = 0; i < durationSamples; i += 1) {
      samples[i] = Math.sin((2 * Math.PI * frequencyHz * i) / sampleRate);
    }
    expect(computeRms(samples)).toBeCloseTo(1 / Math.sqrt(2), 2);
  });

  it("scales linearly with amplitude", () => {
    const unit = new Float32Array([0.1, -0.2, 0.3, -0.1]);
    const scaled = new Float32Array(unit.map((v) => v * 3));
    // Float32 precision (~7 significant digits), not float64 — 5 decimal places is the honest tolerance here.
    expect(computeRms(scaled)).toBeCloseTo(computeRms(unit) * 3, 5);
  });
});

describe("rmsToDbfs", () => {
  it("returns -Infinity for zero", () => {
    expect(rmsToDbfs(0)).toBe(Number.NEGATIVE_INFINITY);
  });

  it("returns 0 dBFS for a full-scale (1.0) RMS value", () => {
    expect(rmsToDbfs(1)).toBeCloseTo(0, 10);
  });

  it("returns -6.02 dBFS for half amplitude (a standard, checkable reference point)", () => {
    expect(rmsToDbfs(0.5)).toBeCloseTo(-6.0206, 3);
  });

  it("is monotonically increasing with rms", () => {
    expect(rmsToDbfs(0.01)).toBeLessThan(rmsToDbfs(0.1));
    expect(rmsToDbfs(0.1)).toBeLessThan(rmsToDbfs(1));
  });
});

describe("floatTo16BitPcm", () => {
  it("encodes little-endian int16, rounding and clamping", () => {
    const bytes = floatTo16BitPcm(new Float32Array([0, 1, -1, 0.5, 2, -2]));
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    expect(bytes.byteLength).toBe(12);
    expect(view.getInt16(0, true)).toBe(0);
    expect(view.getInt16(2, true)).toBe(32767);
    expect(view.getInt16(4, true)).toBe(-32767);
    expect(view.getInt16(6, true)).toBe(16384);
    expect(view.getInt16(8, true)).toBe(32767); // clamped
    expect(view.getInt16(10, true)).toBe(-32767); // clamped
  });
});

describe("downmixToMono", () => {
  it("averages channels sample by sample", () => {
    const mono = downmixToMono([new Float32Array([1, 0.5]), new Float32Array([0, 0.5])]);
    expect(Array.from(mono)).toEqual([0.5, 0.5]);
  });
  it("returns the single channel unchanged for mono input", () => {
    const input = new Float32Array([0.1, 0.2]);
    expect(downmixToMono([input])).toBe(input);
  });
  it("returns an empty buffer for no channels", () => {
    expect(downmixToMono([]).length).toBe(0);
  });
});

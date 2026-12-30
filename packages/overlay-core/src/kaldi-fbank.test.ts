import { describe, expect, it } from "vitest";
import { extractKaldiFbank80 } from "./kaldi-fbank";

function sinePcm(frequencyHz: number, samples: number, amplitude = 16000): Int16Array {
  const pcm = new Int16Array(samples);
  for (let i = 0; i < samples; i += 1) {
    pcm[i] = Math.round(amplitude * Math.sin((2 * Math.PI * frequencyHz * i) / 16000));
  }
  return pcm;
}

function concat(...chunks: Int16Array[]): Int16Array {
  const total = chunks.reduce((sum, chunk) => sum + chunk.length, 0);
  const out = new Int16Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.length;
  }
  return out;
}

function argmax(row: Float32Array): number {
  let best = 0;
  for (let i = 1; i < row.length; i += 1) {
    if (row[i]! > row[best]!) best = i;
  }
  return best;
}

describe("extractKaldiFbank80", () => {
  it("rejects sample rates other than 16 kHz", () => {
    expect(() => extractKaldiFbank80(new Int16Array(400), 8000)).toThrow(/16 kHz/);
    expect(() => extractKaldiFbank80(new Int16Array(400), 48000)).toThrow(/16 kHz/);
  });

  it("returns an empty matrix when fewer than 400 samples are supplied", () => {
    expect(extractKaldiFbank80(new Int16Array(0))).toEqual({
      frames: 0,
      bins: 80,
      data: new Float32Array(0),
    });
    const short = extractKaldiFbank80(new Int16Array(399));
    expect(short.frames).toBe(0);
    expect(short.data.length).toBe(0);
  });

  it("follows Kaldi snip_edges frame count and 80-bin row-major layout", () => {
    expect(extractKaldiFbank80(new Int16Array(400)).frames).toBe(1);
    expect(extractKaldiFbank80(new Int16Array(559)).frames).toBe(1);
    expect(extractKaldiFbank80(new Int16Array(560)).frames).toBe(2);
    const matrix = extractKaldiFbank80(new Int16Array(16000));
    expect(matrix.frames).toBe(Math.floor((16000 - 400) / 160) + 1);
    expect(matrix.bins).toBe(80);
    expect(matrix.data.length).toBe(matrix.frames * 80);
    for (const value of matrix.data) expect(Number.isFinite(value)).toBe(true);
  });

  it("produces finite values for digital silence without -Infinity", () => {
    const matrix = extractKaldiFbank80(new Int16Array(16000));
    expect(matrix.frames).toBeGreaterThan(0);
    for (const value of matrix.data) {
      expect(Number.isFinite(value)).toBe(true);
      expect(value).toBeCloseTo(0, 4);
    }
  });

  it("zeroes a single frame via per-utterance CMVN", () => {
    const matrix = extractKaldiFbank80(sinePcm(440, 400));
    expect(matrix.frames).toBe(1);
    for (const value of matrix.data) expect(Math.abs(value)).toBeLessThan(1e-4);
  });

  it("subtracts each Mel bin's mean across frames (CMVN)", () => {
    const pcm = concat(
      new Int16Array(1600),
      sinePcm(440, 1600),
      new Int16Array(1600),
      sinePcm(3000, 1600),
    );
    const matrix = extractKaldiFbank80(pcm);
    expect(matrix.frames).toBeGreaterThan(10);
    for (let bin = 0; bin < matrix.bins; bin += 1) {
      let sum = 0;
      for (let f = 0; f < matrix.frames; f += 1) sum += matrix.data[f * matrix.bins + bin]!;
      expect(sum / matrix.frames).toBeCloseTo(0, 3);
    }
  });

  it("places a low tone and a high tone in their Mel bins", () => {
    const pcm = concat(sinePcm(440, 1600), sinePcm(3000, 1600));
    const matrix = extractKaldiFbank80(pcm);
    const firstRow = matrix.data.subarray(0, matrix.bins);
    const lastOffset = (matrix.frames - 1) * matrix.bins;
    const lastRow = matrix.data.subarray(lastOffset, lastOffset + matrix.bins);
    const lowPeak = argmax(firstRow);
    const highPeak = argmax(lastRow);
    expect(lowPeak).toBeGreaterThanOrEqual(12);
    expect(lowPeak).toBeLessThanOrEqual(16);
    expect(highPeak).toBeGreaterThanOrEqual(51);
    expect(highPeak).toBeLessThanOrEqual(55);
    expect(highPeak).toBeGreaterThan(lowPeak + 20);
  });

  it("is deterministic for the same PCM input", () => {
    const pcm = concat(sinePcm(220, 800), sinePcm(1700, 800));
    const first = extractKaldiFbank80(pcm);
    const second = extractKaldiFbank80(pcm);
    expect(Array.from(second.data)).toEqual(Array.from(first.data));
  });

  it("removes a constant DC offset before the FFT (no DC-side Mel leak beyond the floor)", () => {
    // Constant input has zero energy after DC removal; its single frame is zeroed.
    const dc = new Int16Array(800).fill(12000);
    const matrix = extractKaldiFbank80(dc);
    expect(matrix.frames).toBe(3);
    for (const value of matrix.data) expect(Math.abs(value)).toBeLessThan(1e-4);
  });
});

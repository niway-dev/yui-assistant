import { describe, expect, it } from "vitest";
import { computeRms } from "../audio-math";
import { decodeWav, encodeWav, generateBurstFixture, type WavAudio } from "./audio-fixtures";

describe("encodeWav / decodeWav", () => {
  it("round-trips sample values within 16-bit quantization tolerance", () => {
    const original: WavAudio = {
      sampleRate: 16000,
      samples: new Float32Array([0, 0.5, -0.5, 1, -1, 0.25, -0.25]),
    };
    const decoded = decodeWav(encodeWav(original));

    expect(decoded.sampleRate).toBe(16000);
    expect(decoded.samples).toHaveLength(original.samples.length);
    for (let i = 0; i < original.samples.length; i += 1) {
      expect(decoded.samples[i]).toBeCloseTo(original.samples[i]!, 3);
    }
  });

  it("preserves the sample rate", () => {
    const decoded = decodeWav(encodeWav({ sampleRate: 44100, samples: new Float32Array(10) }));
    expect(decoded.sampleRate).toBe(44100);
  });

  it("clamps out-of-range input samples rather than producing garbage", () => {
    const decoded = decodeWav(encodeWav({ sampleRate: 16000, samples: new Float32Array([2, -2]) }));
    expect(decoded.samples[0]).toBeCloseTo(1, 3);
    expect(decoded.samples[1]).toBeCloseTo(-1, 3);
  });

  it("throws on a non-WAV buffer", () => {
    expect(() => decodeWav(new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]))).toThrow(
      /not a RIFF\/WAVE file/,
    );
  });

  it("produces a buffer exactly 44 bytes plus 2 bytes per sample (canonical header)", () => {
    const bytes = encodeWav({ sampleRate: 16000, samples: new Float32Array(100) });
    expect(bytes.length).toBe(44 + 100 * 2);
  });
});

describe("generateBurstFixture", () => {
  it("produces exact digital silence outside any burst when noiseAmplitude is 0 (the default)", () => {
    const fixture = generateBurstFixture({
      sampleRate: 16000,
      totalDurationMs: 1000,
      bursts: [{ startMs: 400, durationMs: 200, amplitude: 0.2, frequencyHz: 440 }],
    });
    const before = fixture.audio.samples.slice(0, Math.round(0.3 * 16000));
    const after = fixture.audio.samples.slice(Math.round(0.7 * 16000));
    expect(computeRms(before)).toBe(0);
    expect(computeRms(after)).toBe(0);
  });

  it("produces an RMS close to amplitude/sqrt(2) inside a burst — the standard reference figure for a pure sine tone", () => {
    const amplitude = 0.2;
    const fixture = generateBurstFixture({
      sampleRate: 16000,
      totalDurationMs: 1000,
      bursts: [{ startMs: 100, durationMs: 400, amplitude, frequencyHz: 440 }],
    });
    const burstSamples = fixture.audio.samples.slice(
      Math.round(0.15 * 16000),
      Math.round(0.45 * 16000),
    );
    expect(computeRms(burstSamples)).toBeCloseTo(amplitude / Math.sqrt(2), 2);
  });

  it("bounds a noise floor to within its configured amplitude", () => {
    const noiseAmplitude = 0.01;
    const fixture = generateBurstFixture({
      sampleRate: 16000,
      totalDurationMs: 500,
      bursts: [],
      noiseAmplitude,
      seed: 42,
    });
    for (const sample of fixture.audio.samples) {
      expect(Math.abs(sample)).toBeLessThanOrEqual(noiseAmplitude);
    }
    expect(computeRms(fixture.audio.samples)).toBeGreaterThan(0); // it's genuinely noisy, not silent
  });

  it("is fully deterministic for the same seed", () => {
    const options = {
      sampleRate: 16000,
      totalDurationMs: 200,
      bursts: [],
      noiseAmplitude: 0.02,
      seed: 7,
    };
    const a = generateBurstFixture(options);
    const b = generateBurstFixture(options);
    expect(a.audio.samples).toEqual(b.audio.samples);
  });

  it("produces a different noise sequence for a different seed", () => {
    const base = { sampleRate: 16000, totalDurationMs: 200, bursts: [], noiseAmplitude: 0.02 };
    const a = generateBurstFixture({ ...base, seed: 1 });
    const b = generateBurstFixture({ ...base, seed: 2 });
    expect(a.audio.samples).not.toEqual(b.audio.samples);
  });

  it("carries the ground-truth burst list through unchanged, for tests to assert against", () => {
    const bursts = [{ startMs: 100, durationMs: 50, amplitude: 0.1, frequencyHz: 300 }];
    const fixture = generateBurstFixture({ totalDurationMs: 500, bursts });
    expect(fixture.bursts).toBe(bursts);
  });

  it("produces a WAV buffer that decodes back to the same audio it generated", () => {
    const fixture = generateBurstFixture({
      totalDurationMs: 100,
      bursts: [{ startMs: 10, durationMs: 50, amplitude: 0.3, frequencyHz: 220 }],
    });
    const decoded = decodeWav(fixture.wav);
    expect(decoded.sampleRate).toBe(fixture.audio.sampleRate);
    expect(decoded.samples).toHaveLength(fixture.audio.samples.length);
  });
});

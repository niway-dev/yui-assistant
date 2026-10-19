/**
 * VAD segmentation benchmark. Scoped per docs/execution-plan.md Phase 5's
 * "Scoping note": there is no transcription model in this build yet (Phase
 * 11 is blocked, Phase 8 hasn't started), so this cannot reproduce the prior
 * implementation's "Whisper throughput" table (09 §12) — there is no engine
 * to benchmark. What this measures instead is what this package actually
 * contains: does pre-roll capture the right amount of audio before onset,
 * does the length-based cut (D22) fire at the configured boundary, and does
 * silence correctly end a segment — against synthetic, programmatically-
 * generated fixtures (never real speech; see the Phase 5
 * entry (https://github.com/csdev19/invisible-assistant/blob/f1b179aa46f89f0cd79d9130a8aebabaea537553/docs/progress.md#phase-5--the-core-package) for why that gap is real and explicitly flagged, not silently
 * assumed away).
 */

import { generateBurstFixture } from "../src/testing/audio-fixtures";
import { DEFAULT_VAD_CONFIG, chunkIntoFrames, createVadChannel, type VadSegment } from "../src/vad";

const SAMPLE_RATE = 16000;
const FRAME_DURATION_MS = DEFAULT_VAD_CONFIG.frameDurationMs;
const NOISE_FLOOR_AMPLITUDE = 0.003; // deliberately well below the offset threshold (0.009)

function amplitudeForSineRms(rms: number): number {
  return rms * Math.sqrt(2); // RMS of a pure sine tone is amplitude / sqrt(2)
}

export interface BenchCaseResult {
  name: string;
  pass: boolean;
  details: string;
}

function runThroughVad(
  samples: Float32Array,
  sampleRate: number,
  config = DEFAULT_VAD_CONFIG,
): VadSegment[] {
  const frames = chunkIntoFrames(samples, sampleRate, FRAME_DURATION_MS);
  const channel = createVadChannel("bench", config);
  const segments: VadSegment[] = [];
  for (const frame of frames) {
    const segment = channel.pushFrame(frame);
    if (segment) segments.push(segment);
  }
  return segments;
}

function benchPreRoll(): BenchCaseResult {
  const burstStartMs = 2000;
  const fixture = generateBurstFixture({
    sampleRate: SAMPLE_RATE,
    totalDurationMs: 4000,
    noiseAmplitude: NOISE_FLOOR_AMPLITUDE,
    seed: 1,
    bursts: [
      {
        startMs: burstStartMs,
        durationMs: 1000,
        amplitude: amplitudeForSineRms(0.05),
        frequencyHz: 440,
      },
    ],
  });

  const segments = runThroughVad(fixture.audio.samples, fixture.audio.sampleRate);
  const segment = segments[0];
  if (!segment)
    return { name: "pre-roll capture", pass: false, details: "no segment was detected at all" };

  const expectedStartMs = burstStartMs - DEFAULT_VAD_CONFIG.preRollMs;
  const deltaMs = segment.startTimeMs - expectedStartMs;
  const toleranceMs = FRAME_DURATION_MS * 3; // onset needs 2 confirm frames before pre-roll is captured
  const pass = Math.abs(deltaMs) <= toleranceMs;

  return {
    name: "pre-roll capture (target ~250ms before onset)",
    pass,
    details: `burst starts at ${burstStartMs}ms; expected segment start ~${expectedStartMs}ms; measured ${segment.startTimeMs}ms (delta ${deltaMs}ms, tolerance ±${toleranceMs}ms)`,
  };
}

function benchLengthCut(): BenchCaseResult {
  const config = { ...DEFAULT_VAD_CONFIG, maxSegmentSeconds: 3 };
  const fixture = generateBurstFixture({
    sampleRate: SAMPLE_RATE,
    totalDurationMs: 6000,
    noiseAmplitude: NOISE_FLOOR_AMPLITUDE,
    seed: 2,
    bursts: [
      { startMs: 500, durationMs: 5000, amplitude: amplitudeForSineRms(0.05), frequencyHz: 440 },
    ],
  });

  const segments = runThroughVad(fixture.audio.samples, fixture.audio.sampleRate, config);
  const firstCut = segments.find((s) => s.endReason === "max-length");
  if (!firstCut)
    return { name: "length-based cut (D22)", pass: false, details: "no max-length cut ever fired" };

  const targetMs = config.maxSegmentSeconds * 1000;
  const contentDurationMs = firstCut.frames.length * FRAME_DURATION_MS;
  // D22: the cut lands at the quietest frame *within the last second* — so
  // content duration should land in (target - 1000ms, target], never over.
  const pass = contentDurationMs <= targetMs && contentDurationMs > targetMs - 1000;

  return {
    name: `length-based cut (D22, configured maxSegmentSeconds=${config.maxSegmentSeconds}s)`,
    pass,
    details: `emitted segment content duration ${contentDurationMs}ms against a ${targetMs}ms target (must fall within the trailing 1000ms search window)`,
  };
}

function benchSilenceEnd(): BenchCaseResult {
  const burstStartMs = 500;
  const burstDurationMs = 1000;
  const fixture = generateBurstFixture({
    sampleRate: SAMPLE_RATE,
    totalDurationMs: 3000,
    noiseAmplitude: NOISE_FLOOR_AMPLITUDE,
    seed: 3,
    bursts: [
      {
        startMs: burstStartMs,
        durationMs: burstDurationMs,
        amplitude: amplitudeForSineRms(0.05),
        frequencyHz: 440,
      },
    ],
  });

  const segments = runThroughVad(fixture.audio.samples, fixture.audio.sampleRate);
  const segment = segments.find((s) => s.endReason === "silence");
  if (!segment)
    return {
      name: "silence correctly ends a segment",
      pass: false,
      details: "no silence-ended segment found",
    };

  const expectedEndMs = burstStartMs + burstDurationMs;
  const deltaMs = segment.endTimeMs - expectedEndMs;
  const toleranceMs = FRAME_DURATION_MS * 3;
  const pass = Math.abs(deltaMs) <= toleranceMs;
  const detectionLatencyMs = DEFAULT_VAD_CONFIG.silenceFramesToEndSegment * FRAME_DURATION_MS;

  return {
    name: "silence correctly ends a segment",
    pass,
    details:
      `speech ends ~${expectedEndMs}ms; measured segment content end ${segment.endTimeMs}ms (delta ${deltaMs}ms, tolerance ±${toleranceMs}ms). ` +
      `Segmentation (detection) latency = ${detectionLatencyMs}ms — the hangover window itself, i.e. the number "end of sentence -> segment closed" ` +
      `latency is made of, before any transcription model even sees the audio (09 §12: "the bottleneck is segmentation, not Whisper").`,
  };
}

export function runVadBench(): BenchCaseResult[] {
  return [benchPreRoll(), benchLengthCut(), benchSilenceEnd()];
}

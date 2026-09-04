/**
 * Small, pure audio-math primitives shared by `vad.ts` and `level-meter.ts`.
 * Kept in its own file so both consumers use the exact same RMS definition —
 * derived from first principles here, never opened from any prior
 * implementation (docs/adr/0002-clean-room-policy.md).
 */

/**
 * Textbook root-mean-square of a buffer of samples in the Web-Audio float
 * range `[-1, 1]`. An empty buffer has no signal, so it reads as 0 rather
 * than `NaN`.
 */
export function computeRms(samples: Float32Array): number {
  if (samples.length === 0) return 0;
  let sumOfSquares = 0;
  for (let i = 0; i < samples.length; i += 1) {
    const sample = samples[i]!;
    sumOfSquares += sample * sample;
  }
  return Math.sqrt(sumOfSquares / samples.length);
}

/** Converts a linear RMS value in `[0, 1]` to dBFS, for documentation/debugging only — never used in a threshold comparison (thresholds stay linear, see vad.ts). */
export function rmsToDbfs(rms: number): number {
  if (rms <= 0) return Number.NEGATIVE_INFINITY;
  return 20 * Math.log10(rms);
}

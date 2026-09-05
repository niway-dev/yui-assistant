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

/**
 * Web-Audio float `[-1, 1]` → little-endian signed 16-bit PCM bytes, the
 * sample format whisper-server consumes. Clamped so an out-of-range float
 * never wraps; rounded so a full-scale 1.0 lands on 32767, not 32766.
 */
export function floatTo16BitPcm(samples: Float32Array): Uint8Array {
  const bytes = new Uint8Array(samples.length * 2);
  const view = new DataView(bytes.buffer);
  for (let i = 0; i < samples.length; i += 1) {
    const clamped = Math.max(-1, Math.min(1, samples[i]!));
    view.setInt16(i * 2, Math.round(clamped * 32767), true);
  }
  return bytes;
}

/**
 * Averages N channels into one. System audio is commonly stereo and the
 * microphone mono; the VAD and Whisper always see one channel (spec §1).
 * A single channel is returned as-is (no copy); no channels yields an
 * empty buffer rather than throwing.
 */
export function downmixToMono(channels: readonly Float32Array[]): Float32Array {
  if (channels.length === 0) return new Float32Array(0);
  if (channels.length === 1) return channels[0]!;
  const length = channels[0]!.length;
  const mono = new Float32Array(length);
  for (let i = 0; i < length; i += 1) {
    let sum = 0;
    for (const channel of channels) sum += channel[i] ?? 0;
    mono[i] = sum / channels.length;
  }
  return mono;
}

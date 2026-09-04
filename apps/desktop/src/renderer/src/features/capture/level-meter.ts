/**
 * Level metering off real captured audio — RMS of a PCM buffer, the standard
 * "how loud is this right now" measure. Pure: takes a plain array of samples
 * in Web Audio's own `[-1, 1]` range (what `AnalyserNode.getFloatTimeDomainData`
 * fills), never an `AnalyserNode`/`MediaStream` itself, so this is testable
 * with a synthetic buffer and independent of any live capture pipeline.
 *
 * `general-knowledge/desktop/media-pipeline.md`'s own pattern — "RMS→5 barras"
 * for a different app's mic meter — is the same idea; this is this app's own,
 * separately implemented version (`audioLevels.js`'s RMS math is explicitly
 * out of clean-room bounds — ADR-0002 — so this is derived from first
 * principles: RMS, not read from that file).
 */
export function computeRmsLevel(samples: ArrayLike<number>): number {
  if (samples.length === 0) return 0;
  let sumOfSquares = 0;
  for (let i = 0; i < samples.length; i++) {
    const sample = samples[i] ?? 0;
    sumOfSquares += sample * sample;
  }
  const rms = Math.sqrt(sumOfSquares / samples.length);
  return Math.min(1, Math.max(0, rms));
}

/**
 * Typical speech RMS sits well under 1.0 (silence-to-conversational speech is
 * roughly 0.01–0.2 on this scale), so a raw RMS bar would look nearly empty
 * even for a clearly-speaking channel. A fixed gain, then a clamp, keeps the
 * meter visually legible without needing a live calibration step — good
 * enough for "does real sound move this bar," not a calibrated dB meter.
 */
const METER_GAIN = 4;

export function computeMeterLevel(samples: ArrayLike<number>): number {
  return Math.min(1, computeRmsLevel(samples) * METER_GAIN);
}

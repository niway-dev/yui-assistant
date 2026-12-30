/**
 * Pure TypeScript 16 kHz, 80-bin Kaldi Mel Fbank extractor for CAM++.
 *
 * Mirrors `kaldi-native-fbank` (and therefore 3D-Speaker CAM++'s expected
 * input): 25 ms / 10 ms frames (`snip_edges = true`), per-frame DC removal,
 * pre-emphasis 0.97, Povey window, 512-point FFT, 80 unnormalized triangular
 * Mel filters over 20..7600 Hz, natural log with a small floor, then
 * per-utterance CMVN (mean subtraction per Mel bin). No Node or native import.
 */

export interface FbankMatrix {
  /** Number of frames (rows). */
  frames: number;
  /** Mel bins per frame (columns) — always 80. */
  bins: number;
  /** Row-major `frames * bins` float data, already CMVN-normalized. */
  data: Float32Array;
}

const SAMPLE_RATE = 16000;
const FRAME_LENGTH = 400;
const FRAME_SHIFT = 160;
const FFT_SIZE = 512;
const NUM_BINS = 80;
const NUM_SPECTRUM_BINS = FFT_SIZE / 2 + 1; // 257 (0..256)
const LOW_FREQ_HZ = 20;
const HIGH_FREQ_HZ = 7600;
const PREEMPHASIS = 0.97;
const POVEY_EXPONENT = 0.85;
const ENERGY_FLOOR = 1e-10;

/** Bit-reversal permutation for a 512-point radix-2 FFT. */
const BIT_REVERSED = (() => {
  const table = new Uint16Array(FFT_SIZE);
  for (let i = 0; i < FFT_SIZE; i += 1) {
    let value = i;
    let reversed = 0;
    for (let bit = 0; bit < 9; bit += 1) {
      reversed = (reversed << 1) | (value & 1);
      value >>= 1;
    }
    table[i] = reversed;
  }
  return table;
})();

/** Povey window `pow(0.5 - 0.5 * cos(2 * pi * i / (N - 1)), 0.85)`. */
const POVEY_WINDOW = (() => {
  const window = new Float64Array(FRAME_LENGTH);
  for (let i = 0; i < FRAME_LENGTH; i += 1) {
    window[i] = Math.pow(
      0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (FRAME_LENGTH - 1)),
      POVEY_EXPONENT,
    );
  }
  return window;
})();

function hzToMel(hz: number): number {
  return 1127 * Math.log(1 + hz / 700);
}

/**
 * Triangular Mel filter weights in the Mel domain, Kaldi's `MelBanks` layout:
 * `NUM_BINS + 2` equally spaced Mel points, each filter peaking at 1.
 */
const MEL_WEIGHTS = (() => {
  const weights = new Float64Array(NUM_BINS * NUM_SPECTRUM_BINS);
  const melLow = hzToMel(LOW_FREQ_HZ);
  const melHigh = hzToMel(HIGH_FREQ_HZ);
  const delta = (melHigh - melLow) / (NUM_BINS + 1);
  const binWidthHz = SAMPLE_RATE / FFT_SIZE;
  for (let bin = 0; bin < NUM_BINS; bin += 1) {
    const leftMel = melLow + bin * delta;
    const centerMel = melLow + (bin + 1) * delta;
    const rightMel = melLow + (bin + 2) * delta;
    for (let k = 0; k < NUM_SPECTRUM_BINS; k += 1) {
      const mel = hzToMel(k * binWidthHz);
      if (mel <= leftMel || mel >= rightMel) continue;
      const weight =
        mel <= centerMel
          ? (mel - leftMel) / (centerMel - leftMel)
          : (rightMel - mel) / (rightMel - centerMel);
      weights[bin * NUM_SPECTRUM_BINS + k] = weight;
    }
  }
  return weights;
})();

/** In-place radix-2 Cooley-Tukey FFT on `re`/`im` (length `FFT_SIZE`). */
function fft(re: Float64Array, im: Float64Array): void {
  for (let i = 0; i < FFT_SIZE; i += 1) {
    const j = BIT_REVERSED[i]!;
    if (j > i) {
      const reSwap = re[i]!;
      re[i] = re[j]!;
      re[j] = reSwap;
      const imSwap = im[i]!;
      im[i] = im[j]!;
      im[j] = imSwap;
    }
  }
  for (let size = 2; size <= FFT_SIZE; size <<= 1) {
    const half = size >>> 1;
    const angle = (-2 * Math.PI) / size;
    const stepRe = Math.cos(angle);
    const stepIm = Math.sin(angle);
    for (let start = 0; start < FFT_SIZE; start += size) {
      let twiddleRe = 1;
      let twiddleIm = 0;
      for (let k = 0; k < half; k += 1) {
        const a = start + k;
        const b = a + half;
        const tRe = twiddleRe * re[b]! - twiddleIm * im[b]!;
        const tIm = twiddleRe * im[b]! + twiddleIm * re[b]!;
        re[b] = re[a]! - tRe;
        im[b] = im[a]! - tIm;
        re[a] = re[a]! + tRe;
        im[a] = im[a]! + tIm;
        const nextRe = twiddleRe * stepRe - twiddleIm * stepIm;
        twiddleIm = twiddleRe * stepIm + twiddleIm * stepRe;
        twiddleRe = nextRe;
      }
    }
  }
}

/**
 * Extracts the 80-bin Kaldi Fbank matrix from mono 16-bit PCM at 16 kHz.
 * Frames follow `snip_edges = true`: `floor((N - 400) / 160) + 1`, zero when
 * fewer than 400 samples are supplied. A stationary input is zeroed by CMVN
 * by design (per-utterance mean subtraction per bin).
 */
export function extractKaldiFbank80(pcm16: Int16Array, sampleRate = 16000): FbankMatrix {
  if (sampleRate !== SAMPLE_RATE) {
    throw new Error(`extractKaldiFbank80 requires 16 kHz audio, got ${sampleRate} Hz`);
  }
  const frames =
    pcm16.length < FRAME_LENGTH ? 0 : Math.floor((pcm16.length - FRAME_LENGTH) / FRAME_SHIFT) + 1;
  if (frames === 0) return { frames: 0, bins: NUM_BINS, data: new Float32Array(0) };

  const data = new Float32Array(frames * NUM_BINS);
  const frame = new Float64Array(FRAME_LENGTH);
  const re = new Float64Array(FFT_SIZE);
  const im = new Float64Array(FFT_SIZE);
  const power = new Float64Array(NUM_SPECTRUM_BINS);

  for (let f = 0; f < frames; f += 1) {
    const offset = f * FRAME_SHIFT;
    let samplesMean = 0;
    for (let i = 0; i < FRAME_LENGTH; i += 1) {
      samplesMean += pcm16[offset + i]! / 32768;
    }
    samplesMean /= FRAME_LENGTH;

    let previous = 0;
    for (let i = 0; i < FRAME_LENGTH; i += 1) {
      const sample = pcm16[offset + i]! / 32768 - samplesMean;
      const emphasized = i === 0 ? sample * (1 - PREEMPHASIS) : sample - PREEMPHASIS * previous;
      previous = sample;
      frame[i] = emphasized * POVEY_WINDOW[i]!;
    }

    re.fill(0);
    im.fill(0);
    re.set(frame);
    fft(re, im);
    for (let k = 0; k < NUM_SPECTRUM_BINS; k += 1) {
      power[k] = re[k]! * re[k]! + im[k]! * im[k]!;
    }

    const rowOffset = f * NUM_BINS;
    for (let bin = 0; bin < NUM_BINS; bin += 1) {
      let energy = 0;
      const weightOffset = bin * NUM_SPECTRUM_BINS;
      for (let k = 0; k < NUM_SPECTRUM_BINS; k += 1) {
        const weight = MEL_WEIGHTS[weightOffset + k]!;
        if (weight !== 0) energy += weight * power[k]!;
      }
      data[rowOffset + bin] = Math.log(Math.max(energy, ENERGY_FLOOR));
    }
  }

  // Per-utterance CMVN: subtract each bin's mean across frames.
  for (let bin = 0; bin < NUM_BINS; bin += 1) {
    let sum = 0;
    for (let f = 0; f < frames; f += 1) sum += data[f * NUM_BINS + bin]!;
    const mean = sum / frames;
    for (let f = 0; f < frames; f += 1) {
      const index = f * NUM_BINS + bin;
      data[index] = data[index]! - mean;
    }
  }

  return { frames, bins: NUM_BINS, data };
}

/**
 * Writes the non-speech clips every hallucination measurement uses: silence,
 * room noise, typing and knocks on a desk.
 *
 * These are the inputs that made Whisper invent "Thank you." (ADR-0016) and
 * that make Parakeet answer "Okay." to a keystroke
 * (`docs/learning/2026-09-22-streaming-stt-spike.md` §5). They are synthesized
 * rather than recorded so the measurement can be repeated on any machine, at
 * any time, with the same input — a recorded keyboard would be one keyboard,
 * one room, one microphone.
 *
 * What they are not: a substitute for real audio. Real typing arrives through
 * a microphone's response curve, with room reflections and the speaker's own
 * breathing underneath. Treat a clean result here as necessary, never as
 * sufficient — `fixtures/README.md` is where the real recordings are described.
 *
 * Deterministic by seed, so two runs produce byte-identical files and a
 * regression is a change in the engine, not in the noise.
 *
 * Run: `bun tools/stt-bench/make-noise-clips.ts <out-dir> [--seed N]`
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { writeManifest } from "./manifest";
import { encodeWav16 } from "../../packages/overlay-core/src/wav";

const SAMPLE_RATE = 16_000;

/** Mulberry32: a small deterministic PRNG, so a clip is reproducible without a dependency. */
function seeded(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Box-Muller: uniform noise sounds nothing like a room; Gaussian noise does. */
function gaussian(random: () => number, deviation: number): number {
  const u = Math.max(random(), Number.EPSILON);
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * random()) * deviation;
}

function seconds(count: number): number {
  return Math.round(SAMPLE_RATE * count);
}

function floatTo16BitPcm(samples: Float32Array): Uint8Array {
  const out = new Uint8Array(samples.length * 2);
  const view = new DataView(out.buffer);
  for (let i = 0; i < samples.length; i += 1) {
    const clamped = Math.max(-1, Math.min(1, (samples[i] ?? 0) / 32768));
    view.setInt16(i * 2, Math.round(clamped * 32767), true);
  }
  return out;
}

function noise(random: () => number, durationS: number, amplitude: number): Float32Array {
  const out = new Float32Array(seconds(durationS));
  for (let i = 0; i < out.length; i += 1) out[i] = gaussian(random, amplitude);
  return out;
}

/** A keystroke: a broadband burst of about 8 ms that decays almost immediately. */
function click(random: () => number, amplitude: number): Float32Array {
  const out = new Float32Array(seconds(0.008));
  for (let i = 0; i < out.length; i += 1) {
    out[i] = gaussian(random, amplitude) * Math.exp(-i / (SAMPLE_RATE * 0.0015));
  }
  return out;
}

/** A knock on a desk: a decaying low tone (~110 Hz) with a short broadband attack. */
function knock(random: () => number, amplitude: number): Float32Array {
  const out = new Float32Array(seconds(0.08));
  for (let i = 0; i < out.length; i += 1) {
    const tone = amplitude * Math.sin((2 * Math.PI * 110 * i) / SAMPLE_RATE);
    const decay = Math.exp(-i / (SAMPLE_RATE * 0.015));
    const attack = gaussian(random, amplitude * 0.1) * Math.exp(-i / (SAMPLE_RATE * 0.003));
    out[i] = tone * decay + attack;
  }
  return out;
}

function mixAt(base: Float32Array, insert: Float32Array, atSeconds: number): void {
  const start = seconds(atSeconds);
  for (let i = 0; i < insert.length && start + i < base.length; i += 1) {
    base[start + i] = (base[start + i] ?? 0) + (insert[i] ?? 0);
  }
}

function typing(random: () => number, durationS: number): Float32Array {
  const out = noise(random, durationS, 60);
  for (let at = 0.05; at < durationS - 0.02; at += 0.55 + random() * 0.55) {
    mixAt(out, click(random, 5000 + random() * 7000), at);
  }
  return out;
}

const [outDir] = process.argv.slice(2);
const seedAt = process.argv.indexOf("--seed");
const seed = seedAt === -1 ? 1 : Number(process.argv[seedAt + 1]);
if (!outDir) {
  console.error("usage: bun tools/stt-bench/make-noise-clips.ts <out-dir> [--seed N]");
  process.exit(2);
}

const random = seeded(seed);
const clips: Array<[string, Float32Array]> = [
  ["silence.wav", new Float32Array(seconds(1))],
  ["noise_quiet.wav", noise(random, 0.8, 200)],
  ["noise_breath.wav", noise(random, 0.6, 800)],
  ["typing_0p5s.wav", typing(random, 0.5)],
  ["typing_2s.wav", typing(random, 2)],
  ["typing_6s.wav", typing(random, 6)],
];

const single = noise(random, 0.6, 60);
mixAt(single, knock(random, 20000), 0.1);
clips.push(["knock_single.wav", single]);

const triple = noise(random, 1.5, 60);
for (const at of [0.2, 0.7, 1.1]) mixAt(triple, knock(random, 12000 + random() * 12000), at);
clips.push(["knock_triple.wav", triple]);

mkdirSync(outDir, { recursive: true });
const index = clips.map(([file, samples], i) => ({
  file,
  startMs: i * 1000,
  endMs: 0,
  durationMs: Math.round((samples.length / SAMPLE_RATE) * 1000),
  endReason: "synthetic",
}));
for (const [file, samples] of clips) {
  writeFileSync(join(outDir, file), encodeWav16(floatTo16BitPcm(samples), SAMPLE_RATE));
}
// The same `index.json` a segmented recording produces, so both engine runners
// read a noise fixture with no special case.
writeFileSync(
  join(outDir, "index.json"),
  `${JSON.stringify({ source: "synthetic-noise", sampleRate: SAMPLE_RATE, seed, segments: index }, null, 2)}\n`,
);
const manifest = writeManifest(outDir, {
  corpus: "synthetic-noise",
  // The seed is the whole corpus: these clips are rebuilt from it, never stored.
  selection: { seed },
});
console.log(
  JSON.stringify({ clips: clips.length, outDir, seed, corpusDigest: manifest.corpusDigest }),
);

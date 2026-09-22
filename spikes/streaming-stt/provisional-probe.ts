/**
 * Measures what a provisional ("grey") caption layer would cost and deliver,
 * without changing how segments are cut.
 *
 * The roadmap's grey layer
 * (`docs/specs/2026-09-04-provisional-live-captions-roadmap.md`) is not a
 * shorter VAD cut — re-cutting sooner costs real accuracy, measured in
 * `docs/learning/2026-09-22-streaming-stt-spike.md` §6. It is the *open*
 * segment decoded again every so often: the audio captured so far, decoded
 * whole, shown greyed, replaced when the segment finally closes and the
 * confirmed text arrives. Segmentation, and therefore the confirmed
 * transcript, is untouched.
 *
 * What it reports per segment:
 *
 * - **first text**: how long after speech starts the first grey words exist.
 * - **decode cost**: what each provisional decode costs, which is the CPU a
 *   session would spend per channel on top of the confirmed decode.
 * - **revision rate**: how often a word already shown in grey changes in the
 *   next provisional decode. That is the flicker a person sees, and the number
 *   that decides whether this is pleasant or distracting.
 * - **final agreement**: WER of the last provisional text against the
 *   confirmed text of the same segment.
 *
 * Run (with the sherpa server up):
 *   `bun spikes/streaming-stt/provisional-probe.ts <segments-dir> --url ws://127.0.0.1:18202 [--every-ms 400]`
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { tokenizeForWer, wordErrorRate } from "../../packages/overlay-core/src/wer";
import { readWav16, type SegmentIndexEntry } from "./segment";
import { transcribeSamples } from "./sherpa-ws-client";

const [dir] = process.argv.slice(2);
const flag = (name: string, fallback: string): string => {
  const at = process.argv.indexOf(name);
  return at === -1 ? fallback : (process.argv[at + 1] ?? fallback);
};
const url = flag("--url", "ws://127.0.0.1:18202");
const everyMs = Number(flag("--every-ms", "400"));
const minMs = Number(flag("--min-ms", "2000"));
if (!dir) {
  console.error(
    "usage: bun spikes/streaming-stt/provisional-probe.ts <segments-dir> [--url ws://…]",
  );
  process.exit(2);
}

const index = JSON.parse(readFileSync(join(dir, "index.json"), "utf8")) as {
  segments: SegmentIndexEntry[];
};

let decodes = 0;
let revisedWords = 0;
let shownWords = 0;
const decodeMs: number[] = [];
const firstTextMs: number[] = [];
const finalGaps: number[] = [];

for (const segment of index.segments) {
  const { sampleRate, samples } = readWav16(join(dir, segment.file));
  const durationMs = (samples.length / sampleRate) * 1000;
  if (durationMs < minMs) continue;

  let previous: string[] = [];
  let firstAt: number | null = null;
  for (let at = everyMs; at < durationMs; at += everyMs) {
    const prefix = samples.subarray(0, Math.floor((at / 1000) * sampleRate));
    const startedAt = performance.now();
    const result = await transcribeSamples(prefix, sampleRate, { url });
    decodeMs.push(Math.round(performance.now() - startedAt));
    decodes += 1;
    const words = tokenizeForWer(result.text);
    if (firstAt === null && words.length > 0) firstAt = at;
    // A word counts as revised when the position it occupied now holds
    // something else: that is what the eye sees change, not an appended word.
    for (let i = 0; i < previous.length; i += 1) {
      shownWords += 1;
      if (words[i] !== previous[i]) revisedWords += 1;
    }
    previous = words;
  }

  const confirmed = await transcribeSamples(samples, sampleRate, { url });
  finalGaps.push(wordErrorRate(confirmed.text, previous.join(" ")).wer);
  if (firstAt !== null) firstTextMs.push(firstAt);
}

const median = (values: number[]): number =>
  values.length === 0 ? 0 : [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)]!;
const mean = (values: number[]): number =>
  values.length === 0 ? 0 : values.reduce((a, b) => a + b, 0) / values.length;

console.log(
  JSON.stringify(
    {
      segmentsProbed: firstTextMs.length,
      provisionalDecodes: decodes,
      everyMs,
      decodeMs: {
        p50: median(decodeMs),
        p95: [...decodeMs].sort((a, b) => a - b)[Math.floor(0.95 * decodeMs.length)] ?? 0,
      },
      firstTextMs: { p50: median(firstTextMs) },
      revisionRate: shownWords === 0 ? 0 : Number((revisedWords / shownWords).toFixed(4)),
      lastProvisionalVsConfirmedWer: Number(mean(finalGaps).toFixed(4)),
    },
    null,
    2,
  ),
);

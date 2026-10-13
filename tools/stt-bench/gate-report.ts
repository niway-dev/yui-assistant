/**
 * Measures the transcript confidence gate — `low-token-confidence`, a mean
 * token log-prob below -0.3 — on real speech, which ADR-0023 asked for before
 * the threshold ever moves (spec 2026-10-13 transcription reliability, D11).
 *
 * Every segment of a speech corpus (FLEURS es_419, MLS Spanish, Common Voice
 * Spanish) is real speech, so every segment the gate drops is a false drop:
 * words a person said that the transcript would never show. Optionally a
 * noise run (`make-noise-clips.ts`) supplies the other side — segments the
 * gate *should* drop — so a threshold can be judged on both.
 *
 * Uses the app's own pieces, not copies: `meanTokenLogProb` from the sherpa
 * adapter, `filterHallucination` and its default threshold from
 * `transcript-filter.ts`, `wordErrorRate` from `wer.ts`.
 *
 * Usage:
 *   bun tools/stt-bench/gate-report.ts <speech-results.jsonl> <reference.txt> \
 *     [--noise <noise-results.jsonl>] [--json]
 *
 * The results file is `run-parakeet.ts` output (it carries `tokenLogProbs`).
 */
import { readFileSync } from "node:fs";
import { meanTokenLogProb } from "../../apps/desktop/src/main/transcription/sherpa-transcription";
import {
  DEFAULT_TRANSCRIPT_FILTER_CONFIG,
  filterHallucination,
} from "../../packages/overlay-core/src/transcript-filter";
import { tokenizeForWer, wordErrorRate } from "../../packages/overlay-core/src/wer";

interface ResultLine {
  file?: string;
  text: string;
  tokenLogProbs?: unknown;
}

/** Thresholds the sweep reports, around the shipped -0.3. */
const SWEEP = [-0.15, -0.2, -0.25, -0.3, -0.35, -0.4, -0.5, -0.6];

function readResults(path: string): ResultLine[] {
  return readFileSync(path, "utf8")
    .split("\n")
    .filter((line) => line.trim().length > 0)
    .map((line) => JSON.parse(line) as ResultLine);
}

function percentile(sorted: readonly number[], p: number): number | null {
  if (sorted.length === 0) return null;
  const index = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return sorted[index] ?? null;
}

const round = (value: number | null, digits = 3): number | null =>
  value === null ? null : Number(value.toFixed(digits));

const [resultsPath, referencePath] = process.argv.slice(2);
const noiseAt = process.argv.indexOf("--noise");
const noisePath = noiseAt === -1 ? null : (process.argv[noiseAt + 1] ?? null);
const asJson = process.argv.includes("--json");
if (!resultsPath || !referencePath) {
  console.error(
    "usage: bun tools/stt-bench/gate-report.ts <speech-results.jsonl> <reference.txt> [--noise <noise-results.jsonl>] [--json]",
  );
  process.exit(2);
}

const threshold = DEFAULT_TRANSCRIPT_FILTER_CONFIG.meanTokenLogProbThreshold;
const results = readResults(resultsPath);
const references = readFileSync(referencePath, "utf8").split("\n");

const speech = results.map((result, i) => {
  const score = meanTokenLogProb(result.tokenLogProbs);
  const verdict = filterHallucination({ text: result.text, meanTokenLogProb: score });
  const reference = references[i] ?? "";
  const wer =
    tokenizeForWer(reference).length > 0 ? wordErrorRate(reference, result.text).wer : null;
  return {
    file: result.file ?? String(i),
    score,
    kept: verdict.keep,
    reason: verdict.keep ? null : (verdict.reason ?? null),
    wer,
  };
});

const scored = speech.filter((s) => s.score !== undefined);
const scores = scored.map((s) => s.score as number).sort((a, b) => a - b);
const lowConfidence = speech.filter((s) => s.reason === "low-token-confidence");
const sweep = SWEEP.map((t) => ({
  threshold: t,
  speechDropped: scores.filter((s) => s < t).length,
  speechDropRate:
    scores.length > 0 ? round(scores.filter((s) => s < t).length / scores.length) : null,
}));

let noise: {
  segments: number;
  withText: number;
  sweep: Array<{ threshold: number; caught: number }>;
} | null = null;
if (noisePath) {
  // Only segments where the engine produced words matter: an empty decode
  // needs no gate at all.
  const withText = readResults(noisePath)
    .filter((r) => r.text.trim().length > 0)
    .map((r) => meanTokenLogProb(r.tokenLogProbs));
  noise = {
    segments: readResults(noisePath).length,
    withText: withText.length,
    sweep: SWEEP.map((t) => ({
      threshold: t,
      caught: withText.filter((s) => s !== undefined && s < t).length,
    })),
  };
}

const meanWer = (rows: typeof speech): number | null => {
  const values = rows.map((r) => r.wer).filter((w): w is number => w !== null);
  return values.length > 0 ? round(values.reduce((a, b) => a + b, 0) / values.length) : null;
};

const report = {
  corpusResults: resultsPath,
  threshold,
  segments: speech.length,
  scored: scored.length,
  /** Every segment here is real speech: each low-confidence drop is a false drop. */
  falseDrops: lowConfidence.length,
  falseDropRate: speech.length > 0 ? round(lowConfidence.length / speech.length) : null,
  otherFilterDrops: speech.filter((s) => !s.kept && s.reason !== "low-token-confidence").length,
  score: {
    min: round(scores[0] ?? null),
    p1: round(percentile(scores, 1)),
    p5: round(percentile(scores, 5)),
    p10: round(percentile(scores, 10)),
    p50: round(percentile(scores, 50)),
    /** How far the 5th percentile of real speech sits above the gate. */
    marginP5: scores.length > 0 ? round((percentile(scores, 5) as number) - threshold) : null,
  },
  /** If the dropped segments transcribe about as well as the kept ones, the gate is eating real words. */
  wer: { kept: meanWer(speech.filter((s) => s.kept)), dropped: meanWer(lowConfidence) },
  sweep,
  noise,
  droppedFiles: lowConfidence.map((s) => ({
    file: s.file,
    score: round(s.score ?? null),
    wer: round(s.wer),
  })),
};

if (asJson) {
  console.log(JSON.stringify(report, null, 2));
} else {
  console.log(`gate: mean token log-prob < ${threshold}  (${resultsPath})`);
  console.log(
    `segments ${report.segments}, scored ${report.scored}, false drops ${report.falseDrops} (${report.falseDropRate ?? "n/a"})`,
  );
  console.log(
    `score p1 ${report.score.p1}  p5 ${report.score.p5}  p10 ${report.score.p10}  p50 ${report.score.p50}  margin(p5) ${report.score.marginP5}`,
  );
  console.log(`WER kept ${report.wer.kept}  dropped ${report.wer.dropped}`);
  console.log("threshold  speech dropped  rate    noise caught");
  for (const row of sweep) {
    const caught = noise?.sweep.find((n) => n.threshold === row.threshold)?.caught;
    console.log(
      `${String(row.threshold).padEnd(10)} ${String(row.speechDropped).padEnd(15)} ${String(row.speechDropRate).padEnd(7)} ${
        noise ? `${caught}/${noise.withText}` : "-"
      }`,
    );
  }
}

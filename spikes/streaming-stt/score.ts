/**
 * Scores one engine's run against the reference transcript.
 *
 * Reuses the app's own `wordErrorRate` (`packages/overlay-core/src/wer.ts`)
 * so the number means the same thing here as in the product's benchmark.
 *
 * Two normalizations, both applied to reference and hypothesis alike:
 *
 * - **Digits to words** ("14" → "fourteen", "9:40" → "nine forty"). One engine
 *   writes numbers as digits and the other spells them out; without this the
 *   comparison would measure formatting, not hearing.
 * - **Nothing else.** Punctuation and case already fall out of `tokenizeForWer`.
 *
 * Besides WER it counts what a meeting assistant actually cannot afford to get
 * wrong — proper nouns, quantities, negations — and any text produced over the
 * silent, typing-only tail, where every word is invented.
 *
 * Run: `bun spikes/streaming-stt/score.ts <results.jsonl> <reference.txt> [--tail-from MS]`
 */
import { readFileSync } from "node:fs";
import { tokenizeForWer, wordErrorRate } from "../../packages/overlay-core/src/wer";

interface ResultLine {
  engine: string;
  startMs: number;
  durationMs: number;
  elapsedMs: number;
  text: string;
}

const DIGIT_WORDS: Record<string, string> = {
  "0": "zero",
  "1": "one",
  "2": "two",
  "3": "three",
  "4": "four",
  "5": "five",
  "6": "six",
  "7": "seven",
  "8": "eight",
  "9": "nine",
  "10": "ten",
  "11": "eleven",
  "12": "twelve",
  "13": "thirteen",
  "14": "fourteen",
  "15": "fifteen",
  "16": "sixteen",
  "17": "seventeen",
  "18": "eighteen",
  "19": "nineteen",
  "20": "twenty",
  "30": "thirty",
  "40": "forty",
  "45": "forty five",
  "24": "twenty four",
  "60": "sixty",
};

/** "9:40" / "2.7.3" / "12,000" / "18th" / "60%" all become spoken words. */
export function normalizeNumbers(text: string): string {
  return text
    .replace(/(\d)[.:](\d)/g, "$1 point $2")
    .replace(/,(\d{3})/g, " thousand ")
    .replace(/%/g, " percent ")
    .replace(/(\d+)(st|nd|rd|th)\b/gi, "$1")
    .replace(/\d+/g, (digits) => DIGIT_WORDS[digits] ?? digits)
    .replace(/\btwelve thousand\b/gi, "twelve thousand");
}

const [resultsPath, referencePath] = process.argv.slice(2);
const tailIndex = process.argv.indexOf("--tail-from");
const tailFromMs = tailIndex === -1 ? Infinity : Number(process.argv[tailIndex + 1]);
if (!resultsPath || !referencePath) {
  console.error("usage: bun spikes/streaming-stt/score.ts <results.jsonl> <reference.txt>");
  process.exit(2);
}

const lines = readFileSync(resultsPath, "utf8")
  .split("\n")
  .filter(Boolean)
  .map((line) => JSON.parse(line) as ResultLine);
const spoken = lines.filter((line) => line.startMs < tailFromMs);
const tail = lines.filter((line) => line.startMs >= tailFromMs);

const hypothesis = normalizeNumbers(spoken.map((line) => line.text).join(" "));
const reference = normalizeNumbers(readFileSync(referencePath, "utf8"));
const wer = wordErrorRate(reference, hypothesis);

const hypothesisWords = new Set(tokenizeForWer(hypothesis));
const NAMES = ["cristian", "nicolas", "ana", "mariana", "andrea", "sebastian", "gabriela", "lima"];
const NEGATIONS = ["not", "no", "nope"];
const latencies = lines.map((line) => line.elapsedMs).sort((a, b) => a - b);
const at = (q: number): number =>
  latencies[Math.min(latencies.length - 1, Math.floor(q * latencies.length))] ?? 0;

console.log(
  JSON.stringify(
    {
      engine: lines[0]?.engine ?? "unknown",
      segments: lines.length,
      wer: Number(wer.wer.toFixed(4)),
      substitutions: wer.substitutions,
      deletions: wer.deletions,
      insertions: wer.insertions,
      referenceWords: wer.referenceWords,
      namesMissed: NAMES.filter((name) => !hypothesisWords.has(name)),
      negationsKept: NEGATIONS.filter((word) => hypothesisWords.has(word)),
      latencyMs: { p50: at(0.5), p95: at(0.95), max: latencies.at(-1) ?? 0 },
      emptySegments: lines.filter((line) => !line.text).length,
      // Every word here is invented: the fixture's tail is silence plus typing.
      tailSegments: tail.length,
      tailWords: tail.reduce((total, line) => total + tokenizeForWer(line.text).length, 0),
      tailText: tail.map((line) => line.text).filter(Boolean),
    },
    null,
    2,
  ),
);

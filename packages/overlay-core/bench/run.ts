#!/usr/bin/env bun
/**
 * Phase 5 benchmark tool. Run with `bun run bench` from this package, or
 * `bun bench/run.ts` directly. Prints the real, measured numbers this
 * phase's exit criterion asks for — no numbers here are asserted without
 * being computed against a fixture in this same run.
 *
 * Scope (see bench/vad-bench.ts's own header comment for the full
 * reasoning): this package contains audio segmentation and text filtering,
 * not a transcription engine — Phase 8/11 haven't started. So this
 * benchmarks VAD segmentation timing, echo-detection accuracy, and
 * hallucination-filter accuracy; it does not and cannot reproduce
 * `09-reimplementation-reference.md` §12's Whisper-throughput table.
 */

import { DEFAULT_VAD_CONFIG } from "../src/vad";
import { runEchoBench } from "./echo-bench";
import { runHallucinationBench } from "./hallucination-bench";
import { runVadBench } from "./vad-bench";

function printHeader(title: string): void {
  console.log(`\n${"=".repeat(70)}`);
  console.log(title);
  console.log("=".repeat(70));
}

function main(): number {
  console.log("Phase 5 benchmark — packages/overlay-core");
  console.log(
    "No transcription model exists in this build yet (Phase 8/11 not started) — " +
      "this benchmarks audio segmentation (VAD) and text filtering (echo/hallucination) only.",
  );

  let allPassed = true;

  printHeader(
    "1. VAD threshold configuration (freshly derived, see https://github.com/csdev19/invisible-assistant/blob/f1b179aa46f89f0cd79d9130a8aebabaea537553/docs/progress.md#the-headline-finding-first-the-freshly-derived-vad-thresholds)",
  );
  console.log(`  frameDurationMs:            ${DEFAULT_VAD_CONFIG.frameDurationMs}`);
  console.log(`  onsetRmsThreshold:          ${DEFAULT_VAD_CONFIG.onsetRmsThreshold}`);
  console.log(`  offsetRmsThreshold:         ${DEFAULT_VAD_CONFIG.offsetRmsThreshold}`);
  console.log(`  onsetConfirmFrames:         ${DEFAULT_VAD_CONFIG.onsetConfirmFrames}`);
  console.log(`  silenceFramesToEndSegment:  ${DEFAULT_VAD_CONFIG.silenceFramesToEndSegment}`);
  console.log(`  preRollMs:                  ${DEFAULT_VAD_CONFIG.preRollMs}`);
  console.log(`  maxSegmentSeconds (D22):    ${DEFAULT_VAD_CONFIG.maxSegmentSeconds}`);

  printHeader("2. VAD segmentation — synthetic fixtures");
  for (const result of runVadBench()) {
    allPassed &&= result.pass;
    console.log(`  [${result.pass ? "PASS" : "FAIL"}] ${result.name}`);
    console.log(`         ${result.details}`);
  }

  printHeader("3. Echo detection (D23) — synthetic transcript-pair fixtures");
  const echoBench = runEchoBench();
  for (const c of echoBench.cases) {
    allPassed &&= c.correct;
    console.log(
      `  [${c.correct ? "PASS" : "FAIL"}] ${c.label} — expected=${c.expected} actual=${c.actual} similarity=${c.similarity.toFixed(3)}`,
    );
  }
  console.log(
    `  accuracy: ${(echoBench.accuracy * 100).toFixed(1)}% (${echoBench.cases.length} cases)`,
  );

  printHeader("4. Hallucination filtering (D25) — synthetic junk/real-string fixtures");
  const hallucinationBench = runHallucinationBench();
  for (const c of hallucinationBench.cases) {
    allPassed &&= c.correct;
    console.log(
      `  [${c.correct ? "PASS" : "FAIL"}] ${c.label} — expectedKeep=${c.expectedKeep} actualKeep=${c.actualKeep}${c.reason ? ` reason=${c.reason}` : ""}`,
    );
  }
  console.log(
    `  accuracy: ${(hallucinationBench.accuracy * 100).toFixed(1)}% (${hallucinationBench.cases.length} cases)`,
  );

  printHeader("Summary");
  const detectionLatencyMs =
    DEFAULT_VAD_CONFIG.silenceFramesToEndSegment * DEFAULT_VAD_CONFIG.frameDurationMs;
  console.log(`  VAD segmentation (silence-hangover) detection latency: ${detectionLatencyMs}ms`);
  console.log(`  VAD pre-roll capture window: ${DEFAULT_VAD_CONFIG.preRollMs}ms`);
  console.log(`  Echo-detection accuracy on fixtures: ${(echoBench.accuracy * 100).toFixed(1)}%`);
  console.log(
    `  Hallucination-filter accuracy on fixtures: ${(hallucinationBench.accuracy * 100).toFixed(1)}%`,
  );
  console.log(
    "  NOT measured here (no transcription engine exists yet — Phase 11 blocked on O1, Phase 8 not started): " +
      "Whisper throughput, end-of-sentence-to-answer latency, session digest latency (09 §12's own table). " +
      "Re-run this scope's equivalent once a real model exists.",
  );
  console.log(`\n  Overall: ${allPassed ? "ALL CHECKS PASSED" : "SOME CHECKS FAILED"}`);

  return allPassed ? 0 : 1;
}

process.exit(main());

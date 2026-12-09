# 11 — Add diarization benchmark harness and update living desktop documentation

| Field                  | Value                                                                                                                        |
| ---------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| **ID**                 | `11`                                                                                                                         |
| **Priority**           | `P2`                                                                                                                         |
| **Wave**               | `Wave 6`                                                                                                                     |
| **Risk**               | 🟢 Low                                                                                                                       |
| **Depends on**         | `09`, `10`                                                                                                                   |
| **Blocks**             | `None`                                                                                                                       |
| **Surface / Evidence** | `None (non-UI)`                                                                                                              |
| **Workers**            | `Sonnet medium` (benchmark harness) + `Haiku high` (documentation updates) — Antigravity: `Hydrogen medium` + `Hydrogen low` |
| **Suggested branch**   | `docs/diarization-bench-and-docs`                                                                                            |

## Problem & evidence

`CLAUDE.md` ("Docs track the code") requires every observable UI, pipeline, and setting change to update the matching `apps/documentation/src/content/docs/desktop/` pages, and ADR 0092 requires a repeatable benchmark harness to calibrate `mic`/`system` thresholds and verify WASM latency on real EN/ES audio rather than guessing.

**Verified on HEAD (`55a1db7b`):**

- `apps/documentation/src/content/docs/desktop/transcription-pipeline.mdx:24-28,142-153,188-189`: states `"No speaker separation inside them. Everyone on the far end is one speaker (D6)."` and omits `voiceId`.
- `apps/documentation/src/content/docs/desktop/transcription-engines.mdx:15-25`: documents only Parakeet and `sherpa-onnx-offline-websocket-server`.
- `apps/documentation/src/content/docs/desktop/flow/call-replay.mdx:97-139,207-210,239-244,281-307`: documents `ME`/`THEM`-only headers, filters, exports, `OwnerChip`, and omits `speakers.json`.
- `apps/documentation/src/content/docs/desktop/flow/panel.mdx:1-60` and `apps/documentation/src/content/docs/desktop/flow/settings.mdx:1-60`: do not document inline speaker rename or Settings → Transcription Speaker separation row.
- `tools/stt-bench/gate-report.ts:1-40` and `tools/stt-bench/score.ts:1-40`: provide the existing transcription benchmark pattern; no speaker diarization benchmark exists.

**Concrete failure:** Without a benchmark harness, `mic` false-split rate and Stage A WASM latency remain unmeasured, and living docs contradict the shipped app (violating `CLAUDE.md`).

## Objective & scope

**Goal:** Add a repeatable diarization scoring & CLI benchmark script (`tools/stt-bench/diar-bench.ts`) computing per-channel permutation-invariant accuracy, 1-person `mic` false-split rate, and Stage A latency percentiles, and update all six living desktop docs pages verified against the actual shipped code (honestly marking live-unverified parts per `CLAUDE.md`).

**In scope:**

- Create `tools/stt-bench/diar-bench.ts` + `diar-bench.test.ts` exporting `optimalPermutationAccuracy`, `falseSplitRate`, `scoreChannelDiarization`, and `scoreCallDiarization`, plus a CLI entry `bun tools/stt-bench/diar-bench.ts <manifest.json>` printing a JSON summary.
- Update `transcription-pipeline.mdx`, `transcription-engines.mdx`, `flow/call-replay.mdx`, `flow/panel.mdx`, `flow/settings.mdx`, and `settings-and-memory.mdx` after reading the shipped code paths from Issues `01`–`10` to ensure zero drift.
- Keep `"not verified live"` notices anywhere real macOS calls have not yet been executed (honesty rule in `CLAUDE.md`).

**Out of scope:**

- Committing large audio fixtures to git (audio stays local/external as in `tools/stt-bench/fetch-corpus.sh`).
- Changing production clustering thresholds until real EN/ES benchmark runs complete.

## Solution design

### Files to touch

| Action | Path                                                                     | Responsibility                                                                                                                                |
| ------ | ------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------- |
| Create | `tools/stt-bench/diar-bench.ts`                                          | Pure per-channel scoring helpers + CLI scoring precomputed prediction manifest JSON                                                           |
| Create | `tools/stt-bench/diar-bench.test.ts`                                     | Unit tests for permutation-invariant accuracy, unassigned penalty, `falseSplitRate`, per-channel grouping, nearest-rank p50/p95               |
| Modify | `apps/documentation/src/content/docs/desktop/transcription-pipeline.mdx` | Document `voiceId`, Stage A parallel clustering, Stage B post-call refinement, and `speakers.json`                                            |
| Modify | `apps/documentation/src/content/docs/desktop/transcription-engines.mdx`  | Document CAM++ + Pyannote 3.0 models, `onnxruntime-web` worker, and `sherpa-onnx-offline-speaker-diarization`                                 |
| Modify | `apps/documentation/src/content/docs/desktop/flow/call-replay.mdx`       | Document speaker turn headers, rename/merge/reassign popovers, speaker filter pills, `Re-detect speakers…`, `ownerLabel`, and `speakers.json` |
| Modify | `apps/documentation/src/content/docs/desktop/flow/panel.mdx`             | Document multi-speaker bubbles and inline in-DOM rename popover                                                                               |
| Modify | `apps/documentation/src/content/docs/desktop/flow/settings.mdx`          | Document Settings → Transcription Speaker separation row and `speakerDiarizationEnabled` default (`true`)                                     |
| Modify | `apps/documentation/src/content/docs/desktop/settings-and-memory.mdx`    | Document `sessions/<id>/speakers.json` sidecar and `speakerDiarizationEnabled` persistence per `CLAUDE.md`                                    |

### Contracts, interfaces and options

```ts
// tools/stt-bench/diar-bench.ts
export interface LabeledSegment {
  channel: "mic" | "system";
  startMs: number;
  endMs: number;
  trueSpeaker: string;
}
export interface PredictedSegment {
  channel: "mic" | "system";
  predictedVoiceId: string | undefined;
  latencyMs?: number;
}
export interface DiarizationManifest {
  truth: LabeledSegment[];
  predicted: PredictedSegment[];
}
export interface DiarizationScore {
  totalSegments: number;
  assignedSegments: number;
  trueSpeakerCount: number;
  predictedSpeakerCount: number;
  /** True when trueSpeakerCount === 1 && predictedSpeakerCount > 1. */
  falseSplit: boolean;
  /** Best 1-to-1 cluster-to-speaker accuracy over totalSegments (unassigned segments count as misses; 0..1, 1 on empty). */
  permutationAccuracy: number;
  /** Nearest-rank percentiles over finite latencyMs values (null when none). */
  p50LatencyMs: number | null;
  p95LatencyMs: number | null;
}

export function optimalPermutationAccuracy(
  pairs: readonly { truth: string; predicted: string | undefined }[],
): number;
// Strict 1-to-1 assignment from predicted cluster IDs to true speaker IDs maximizing matched count / pairs.length (exact branch-and-bound when Math.max(trueSpeakerCount, predictedSpeakerCount) <= 12, greedy fallback above 12). Unassigned (`undefined`) always scores 0.
export function falseSplitRate(
  scores: readonly Pick<DiarizationScore, "trueSpeakerCount" | "falseSplit">[],
): number;
// Fraction of single-speaker fixtures (`trueSpeakerCount === 1`) where `falseSplit === true` (0 when none).
export function scoreChannelDiarization(
  truth: readonly LabeledSegment[],
  predicted: readonly PredictedSegment[],
): DiarizationScore;
// Throws Error("diar-bench: truth and predicted length mismatch") if lengths differ.
// Ignores non-finite or negative `latencyMs` values when computing nearest-rank percentile: sorted[Math.ceil((p / 100) * sorted.length) - 1].
export function scoreCallDiarization(
  truth: readonly LabeledSegment[],
  predicted: readonly PredictedSegment[],
): { mic: DiarizationScore; system: DiarizationScore };
// Validates truth.length === predicted.length and truth[i].channel === predicted[i].channel (else throws Error("diar-bench: channel mismatch at index " + i)), then splits by channel ("mic" vs "system") and scores each independently.
```

CLI contract (`if (import.meta.main)`):

- Usage: `bun tools/stt-bench/diar-bench.ts <manifest.json>` (reads `DiarizationManifest` JSON from `process.argv[2]`, runs `scoreCallDiarization`, prints `JSON.stringify(result, null, 2)` to stdout; exits `2` with usage message on stderr if arg missing, exits `1` with error message on stderr if file is unreadable or JSON/shape is invalid).

### Edge cases

| Case                                                                                           | Expected behavior                                                                                                                                                                     |
| ---------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Permuted cluster IDs (`them:2` = Ana, `them:1` = Carlos) across 5 speakers                     | `optimalPermutationAccuracy` returns `1.0`                                                                                                                                            |
| Mixed call with 1 `"mic"` speaker (falsely split into `me:1`/`me:2`) and 3 `"system"` speakers | `scoreCallDiarization` reports `mic.falseSplit === true` without being masked by `"system"` speakers                                                                                  |
| `predictedVoiceId === undefined` on 2 of 10 segments                                           | `assignedSegments: 8`, unassigned count as misses in `permutationAccuracy` (max `0.8`)                                                                                                |
| `predictedSpeakerCount > trueSpeakerCount` (over-split)                                        | Strict 1-to-1 mapping maps only `trueSpeakerCount` clusters; extra clusters count as misses                                                                                           |
| `truth.length !== predicted.length`                                                            | Throws `Error("diar-bench: truth and predicted length mismatch")`                                                                                                                     |
| Empty input array                                                                              | Returns `{ totalSegments: 0, assignedSegments: 0, trueSpeakerCount: 0, predictedSpeakerCount: 0, falseSplit: false, permutationAccuracy: 1, p50LatencyMs: null, p95LatencyMs: null }` |

### Existing code to reuse

- `tools/stt-bench/score.ts:1-60`: mirror pure metric export + CLI script conventions.
- `apps/documentation/src/content/docs/desktop/flow/call-replay.mdx:11-20`: mirror exact `"Not verified live."` honesty block style.

## Decisions

| Decision                                                                  | Chosen                                                                          | Rejected                                                  | Owner         | Status  |
| ------------------------------------------------------------------------- | ------------------------------------------------------------------------------- | --------------------------------------------------------- | ------------- | ------- |
| Place diarization bench under existing `tools/stt-bench/`                 | Reuses existing corpus/bench conventions without a new top-level package        | Creating a new `tools/diar-bench/` package                | agent-default | settled |
| Score `mic` and `system` channels independently in `scoreCallDiarization` | Prevents multi-speaker `system` turns from masking a 1-person `mic` false split | Pooling both channels hides `mic` false-split regressions | agent-default | settled |

## Execution units

### U1 — Implement `tools/stt-bench/diar-bench.ts` and `diar-bench.test.ts` (`Sonnet medium` / `Hydrogen medium`)

- **Read:** `tools/stt-bench/score.ts:1-60`, `tools/stt-bench/gate-report.ts:1-50`
- **TDD first:** Create `tools/stt-bench/diar-bench.test.ts` covering all 6 rows in `### Edge cases` plus `falseSplitRate` and nearest-rank `p50LatencyMs`/`p95LatencyMs`. Confirm failure.
- **Edit:** Create `tools/stt-bench/diar-bench.ts`.
- **Check:** `bun test tools/stt-bench/diar-bench.test.ts` → exit `0`.
- **Stop & escalate if:** `bun test` cannot resolve imports from `tools/stt-bench/`.

### U2 — Update the six living desktop docs pages (`Haiku high` / `Hydrogen low`)

- **Read:** `package.json:45-60`, `apps/documentation/src/content/docs/desktop/transcription-pipeline.mdx:1-213`, `apps/documentation/src/content/docs/desktop/transcription-engines.mdx:1-143`, `apps/documentation/src/content/docs/desktop/flow/call-replay.mdx:95-145,205-248,280-320`, `apps/documentation/src/content/docs/desktop/flow/panel.mdx:1-120`, `apps/documentation/src/content/docs/desktop/flow/settings.mdx:1-120`, `apps/documentation/src/content/docs/desktop/settings-and-memory.mdx:1-120`, plus shipped code from Issues `01`–`10` (already merged/stacked when Wave 6 runs: `packages/overlay-core/src/speakers.ts`, `apps/desktop/src/main/ipc/session-speakers.ipc.ts`, `apps/desktop/src/main/diarization/`).
- **TDD first:** Run `bun run verify:shared` as clean baseline.
- **Edit:** Update all six `.mdx` pages with exact shipped paths, IPC names, `voiceId`, `speakers.json`, `speakerDiarizationEnabled`, UI controls, and `"not verified live"` annotations.
- **Check:** `bun run verify:shared` → exit `0`.
- **Stop & escalate if:** Issues `01`–`10` have not landed yet on the branch, any of the six `.mdx` files moved, or any shipped symbol diverges from `01`–`10`.

## Acceptance criteria

- [ ] **AC1** `tools/stt-bench/diar-bench.ts` exports `optimalPermutationAccuracy`, `falseSplitRate`, `scoreChannelDiarization`, and `scoreCallDiarization`, runs as a CLI on a manifest JSON, and passes `diar-bench.test.ts`.
- [ ] **AC2** All six desktop documentation pages accurately reflect shipped Stage A, Stage B, `speakers.json`, live rename, Call Replay controls, and Settings row without claiming unverified live checks.
- [ ] **AC3** `bun run verify:shared` and `bun run verify:desktop` exit `0`.

## Verification

```sh
bun test tools/stt-bench/diar-bench.test.ts
bun run verify:shared
bun run verify:desktop
```

- **Before fix:** `diar-bench.test.ts` fails (missing file); desktop docs still state no speaker separation exists.
- **After fix:** All three commands exit `0` (`verify:shared` checks lint/format/scripts/docs; `verify:desktop` builds shared packages and runs desktop `check-types` + `test`).

## Risks & gotchas

- **Honesty invariant (`CLAUDE.md`):** Never claim Stage A latency, real-call accuracy, or macOS capture-invisibility of the new popovers were verified live unless actually run on macOS and recorded.
- **Formatting:** Run `oxfmt` if `verify:shared` reports formatting drift in `.mdx` or `.ts`.

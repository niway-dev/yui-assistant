# 05 — Implement pure diarization port, Kaldi Fbank, online clusterer, and offline alignment

| Field                  | Value                                                                                                                                        |
| ---------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| **ID**                 | `05`                                                                                                                                         |
| **Priority**           | `P0`                                                                                                                                         |
| **Wave**               | `Wave 2`                                                                                                                                     |
| **Risk**               | 🟡 Medium                                                                                                                                    |
| **Depends on**         | `01`                                                                                                                                         |
| **Blocks**             | `09`, `10`                                                                                                                                   |
| **Surface / Evidence** | `None (non-UI)`                                                                                                                              |
| **Workers**            | `Sonnet high` (Fbank DSP + clusterer + bipartite alignment) + `Haiku high` (package exports) — Antigravity: `Hydrogen high` + `Hydrogen low` |
| **Suggested branch**   | `feat/overlay-core-diarization-algorithms`                                                                                                   |

## Problem & evidence

Neither Stage A (live per-segment speaker clustering) nor Stage B (post-call offline diarization alignment and live-label preservation) has any pure, testable algorithm layer in `packages/overlay-core`.

**Verified on HEAD (`55a1db7b`):**

- `packages/overlay-core/src/transcription-port.ts:1-44`: demonstrates the pure port-interface pattern used by `TranscriptionService` so engines remain swappable and unit-testable without Electron.
- `packages/overlay-core/package.json:13-105` and `packages/overlay-core/tsdown.config.ts:4-42`: contain no speaker-embedding port, Fbank extractor, online clusterer, or diarization-alignment module.

**Concrete failure:** Without pure deterministic algorithms in `overlay-core`, live clustering thresholds (`mic` two-hit confirmation vs `system`), CAM++ 80-bin Kaldi Fbank preprocessing, and Stage B cluster-matching cannot be unit-tested or calibrated independently of Electron workers and binaries.

## Objective & scope

**Goal:** Build and unit-test the four pure diarization modules in `packages/overlay-core`: `SpeakerEmbeddingPort`, 80-dim Kaldi Fbank feature extractor (for CAM++), channel-aware `OnlineSpeakerClusterer`, and `diarization-align` (stdout parser + word-aware overlap alignment + maximum-overlap cluster matcher).

**In scope:**

- `speaker-embedding-port.ts`: `SpeakerEmbeddingPort`, `l2Normalize` (pure, allocates new `Float32Array`), `cosineSimilarity`.
- `kaldi-fbank.ts` + `.test.ts`: pure TS 16 kHz, 80-bin Kaldi Mel filterbank matching `kaldi-native-fbank` / 3D-Speaker CAM++.
- `speaker-clusterer.ts` + `.test.ts`: L2 cosine online clusterer with `DEFAULT_CLUSTERER_CONFIG` presets for `"me"` and `"them"`, candidate confirmation buffer, and `maxSpeakers = 12`.
- `diarization-align.ts` + `.test.ts`: `parseSherpaDiarizationOutput`, `matchOfflineClustersToLive`, and `alignOfflineSpansToEvents`.
- Export all four subpaths in `packages/overlay-core/package.json` and `packages/overlay-core/tsdown.config.ts`.

**Out of scope:**

- ONNX Runtime WASM worker (`09`) and `sherpa-onnx-offline-speaker-diarization` child runner (`10`).

## Solution design

### Files to touch

| Action | Path                                                  | Responsibility                                                                                                      |
| ------ | ----------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| Create | `packages/overlay-core/src/speaker-embedding-port.ts` | `SpeakerEmbeddingPort`, `l2Normalize`, `cosineSimilarity`                                                           |
| Create | `packages/overlay-core/src/kaldi-fbank.ts`            | Pure TS 80-bin Kaldi Mel Fbank extractor (`extractKaldiFbank80`) with radix-2 FFT and CMVN                          |
| Create | `packages/overlay-core/src/kaldi-fbank.test.ts`       | Tests frame count, silence stability, sine peak bin, CMVN zero-mean, sampleRate assertion                           |
| Create | `packages/overlay-core/src/speaker-clusterer.ts`      | `ClustererConfig`, `DEFAULT_CLUSTERER_CONFIG`, `OnlineSpeakerClusterer`                                             |
| Create | `packages/overlay-core/src/speaker-clusterer.test.ts` | Tests 1-speaker stability, 5-speaker separation, `mic` two-hit guard, short-segment gate, cap of 12                 |
| Create | `packages/overlay-core/src/diarization-align.ts`      | `OfflineDiarizationSpan`, `parseSherpaDiarizationOutput`, `matchOfflineClustersToLive`, `alignOfflineSpansToEvents` |
| Create | `packages/overlay-core/src/diarization-align.test.ts` | Tests stdout parsing, word-weighted overlap, live-label preservation, `reservedVoiceIds`                            |
| Modify | `packages/overlay-core/package.json`                  | Export `./speaker-embedding-port`, `./kaldi-fbank`, `./speaker-clusterer`, `./diarization-align`                    |
| Modify | `packages/overlay-core/tsdown.config.ts`              | Add the four new entries to `entry`                                                                                 |

### Contracts, interfaces and options

```ts
// speaker-embedding-port.ts
export interface SpeakerEmbeddingPort {
  extract(
    pcm16: Int16Array,
    sampleRate: number,
    signal?: AbortSignal,
  ): Promise<Float32Array | null>;
}
export function l2Normalize(vec: Float32Array): Float32Array; // returns new Float32Array; returns zero-filled copy if norm === 0
export function cosineSimilarity(a: Float32Array, b: Float32Array): number; // returns 0 if length mismatch or either norm === 0

// kaldi-fbank.ts
export interface FbankMatrix {
  frames: number;
  bins: 80;
  data: Float32Array;
} // row-major [frames, 80]
export function extractKaldiFbank80(pcm16: Int16Array, sampleRate?: number): FbankMatrix;
// Exact Kaldi / sherpa-onnx fbank steps (throws Error if sampleRate !== 16000):
// 1. Scale pcm16[i] / 32768 -> [-1, 1]; snip_edges=true -> frames = N < 400 ? 0 : Math.floor((N - 400) / 160) + 1.
// 2. Per frame (length 400): remove_dc_offset (subtract frame mean), then preemphasis (0.97: y[0] = x[0] * (1 - 0.97); y[i] = x[i] - 0.97 * x[i-1]), then Povey window pow(0.5 - 0.5*cos(2*pi*i/399), 0.85).
// 3. Zero-pad to 512, radix-2 FFT, power spectrum (re^2 + im^2) over 257 bins.
// 4. 80 unnormalized triangular mel filters (peak height 1.0 at center Mel, evaluated at exact FFT bin frequencies k * 16000 / 512 for k = 0..256) over [20..7600 Hz] using mel(f) = 1127 * Math.log(1 + f / 700), natural log Math.log(Math.max(energy, 1e-10)).
// 5. Per-utterance CMVN: subtract mean across frames for each of the 80 bins.

// speaker-clusterer.ts
export interface ClustererConfig {
  channel: Speaker;
  matchThreshold: number;
  updateThreshold: number;
  minMatchDurationMs: number;
  minSpawnDurationMs: number;
  minUpdateDurationMs: number;
  maxSpeakers: number;
  requireSecondHitToSpawn: boolean;
  strongSingleHitDurationMs: number;
  strongSingleHitMaxSim: number;
  candidateMatchThreshold: number;
}
export const DEFAULT_CLUSTERER_CONFIG: Readonly<Record<Speaker, ClustererConfig>> = {
  them: {
    channel: "them",
    matchThreshold: 0.5,
    updateThreshold: 0.6,
    minMatchDurationMs: 400,
    minSpawnDurationMs: 800,
    minUpdateDurationMs: 1200,
    maxSpeakers: 12,
    requireSecondHitToSpawn: false,
    strongSingleHitDurationMs: 2000,
    strongSingleHitMaxSim: 0.3,
    candidateMatchThreshold: 0.55,
  },
  me: {
    channel: "me",
    matchThreshold: 0.4,
    updateThreshold: 0.55,
    minMatchDurationMs: 400,
    minSpawnDurationMs: 800,
    minUpdateDurationMs: 1200,
    maxSpeakers: 12,
    requireSecondHitToSpawn: true,
    strongSingleHitDurationMs: 2000,
    strongSingleHitMaxSim: 0.3,
    candidateMatchThreshold: 0.55,
  },
};
export class OnlineSpeakerClusterer {
  constructor(config: Partial<ClustererConfig> & { channel: Speaker });
  assign(embedding: Float32Array, durationMs: number): VoiceId | undefined;
  clusterCount(): number;
}
// Exact rules:
// - Reject non-finite (`NaN`/`Infinity`) or zero-norm embeddings -> return undefined. Always L2-normalize valid incoming embeddings (`unit = l2Normalize(embedding)`) before comparison, centroid accumulation, or candidate buffering.
// - First cluster (clusters.length === 0): spawns `${channel}:1` immediately once durationMs >= minSpawnDurationMs (even on `me`).
// - `durationMs < minMatchDurationMs` -> return undefined.
// - `minMatchDurationMs <= durationMs < minSpawnDurationMs` -> match best cluster only if sim >= matchThreshold + 0.08; never spawn.
// - `durationMs >= minSpawnDurationMs`: if best sim >= matchThreshold -> assign; update centroid with running weighted mean (sum += unit * Math.min(durationMs, 5000); re-normalize) if sim >= updateThreshold && durationMs >= minUpdateDurationMs.
// - Below matchThreshold: if clusters.length >= maxSpeakers -> assign nearest cluster (no centroid update).
// - Else if !requireSecondHitToSpawn || (durationMs >= strongSingleHitDurationMs && bestSim < strongSingleHitMaxSim) -> spawn `${channel}:${clusters.length + 1}`.
// - Else (pending candidate buffer, max 4 entries FIFO): if an existing candidate matches with sim >= candidateMatchThreshold -> spawn `${channel}:${clusters.length + 1}` using L2-normalized weighted sum `cand.unit * Math.min(cand.durationMs, 5000) + unit * Math.min(durationMs, 5000)` and remove candidate; else push `{ unit, durationMs }` and return undefined.

// diarization-align.ts
export interface OfflineDiarizationSpan {
  startMs: number;
  endMs: number;
  clusterId: number;
}
export function parseSherpaDiarizationOutput(stdout: string): OfflineDiarizationSpan[];
// Splits on /\r?\n/; matches /^\s*(\d+(?:\.\d+)?)\s+--\s+(\d+(?:\.\d+)?)\s+speaker_(\d+)\b/; rounds seconds*1000 via Math.round; drops spans with endMs <= startMs.
export function matchOfflineClustersToLive(
  overlapMatrix: ReadonlyMap<number, ReadonlyMap<VoiceId, number>>, // offlineClusterId -> (liveVoiceId -> overlapMs; entries with overlapMs <= 0 or wrong channel ignored)
  channel: Speaker,
  reservedVoiceIds?: ReadonlySet<VoiceId>, // filtered to voiceChannel(id) === channel
): Map<number, VoiceId>;
// Greedy descending by overlapMs (tie-break: lower clusterId, then lower voiceNumber) for 1-to-1 matching; unmatched clusters (including those with empty inner map) sorted by ascending clusterId get `${channel}:${nextFree}` starting above max(used/reserved voice numbers on `channel`).
export function alignOfflineSpansToEvents(input: {
  channel: Speaker;
  partStartedAt: number; // spans are relative to partStartedAt (0..partDurationMs)
  events: readonly SpeechEvent[]; // filters to event.speaker === channel && !event.echo
  spans: readonly OfflineDiarizationSpan[];
  existingLiveVoiceIds?: ReadonlyMap<string, VoiceId>; // speechSpeakerKey -> live VoiceId (falls back to valid event.voiceId if absent)
  reservedVoiceIds?: ReadonlySet<VoiceId>;
}): Record<string, VoiceId>; // keyed by speechSpeakerKey(event); ties on equal span overlap break by lower clusterId; every winning offline clusterId is inserted into overlapMatrix (even with empty live overlap) so it receives a VoiceId.
```

### Edge cases

| Case                                                                                                     | Expected behavior                                                                                                                                                                                                                         |
| -------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `< 400` samples or all-zero silence in `extractKaldiFbank80`                                             | `{ frames: 0, bins: 80, data: Float32Array(0) }` for `< 400` samples; finite (zero NaN/Inf) matrix for silence                                                                                                                            |
| First `>= 800 ms` segment on `me` (`clusters.length === 0`)                                              | Spawns `me:1` immediately (two-hit guard protects creating `me:2+`, not `me:1`)                                                                                                                                                           |
| Single 1.0 s outlier on `mic` (`sim = 0.35`) followed by normal speech                                   | Held in candidate buffer (`undefined`), does NOT spawn `me:2`; 2nd matching outlier (`sim >= 0.55`) confirms `me:2`                                                                                                                       |
| 15 distinct voices on `them` (above `maxSpeakers = 12`)                                                  | First 12 spawn `them:1..12`; voices 13–15 assign to nearest existing centroid without updating it                                                                                                                                         |
| `sherpa-onnx` stdout with config header, `"Started"`, and `"0.500 -- 2.100 speaker_00 confidence=0.910"` | Returns `[{ startMs: 500, endMs: 2100, clusterId: 0 }]`; ignores invalid `endMs <= startMs`                                                                                                                                               |
| Event with valid `words: [{ w, s, e }]` (at least one `e > s`)                                           | Overlap sums intervals `[event.t - partStartedAt + w.s, event.t - partStartedAt + w.e)` against spans; empty/malformed/zero-width `words` falls back to `[event.t - partStartedAt, event.t - partStartedAt + (event.durationMs ?? 2000))` |
| Live `them:1` ("Ana") and `them:2` ("Carlos") swapped by offline (`speaker_01` / `speaker_00`)           | `matchOfflineClustersToLive` maps `speaker_01 -> them:1` and `speaker_00 -> them:2`                                                                                                                                                       |
| Event with zero overlap with all offline spans or `echo: true`                                           | Omitted from returned `refined` record                                                                                                                                                                                                    |

### Existing code to reuse

- `packages/overlay-core/src/transcription-port.ts:1-44`: mirror port documentation and zero-dependency conventions.
- `packages/overlay-core/src/vad.ts:1-90`: mirror pure DSP style over `Float32Array`/`Int16Array`.

## Decisions

| Decision                                                                              | Chosen                                                                                          | Rejected                                                            | Owner         | Status       |
| ------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- | ------------------------------------------------------------------- | ------------- | ------------ |
| Pure TS Kaldi Fbank in `overlay-core`                                                 | Runs identically in WASM worker, unit tests, and bench scripts with zero native addon           | Native Kaldi C++ addon hits Electron 44 N-API restrictions          | agent-default | settled      |
| `mic` two-hit confirmation (`me:2+`) with `>= 2 s` / `sim < 0.30` strong escape hatch | Prevents false splits on 1-person headset calls while detecting a genuine 2nd voice in the room | Same threshold on `mic` and `system` falsely splits laughs/whispers | agent-default | review-in-PR |

## Execution units

### U1 — Implement `speaker-embedding-port.ts` and `kaldi-fbank.ts` (`Sonnet high` / `Hydrogen high`)

- **Read:** `packages/overlay-core/src/transcription-port.ts:1-44`, `packages/overlay-core/src/vad.ts:1-60`
- **TDD first:** Write `kaldi-fbank.test.ts` asserting frame count, `< 400` sample empty matrix, silence finiteness, CMVN zero-mean (`|mean| < 1e-4`), peak Mel bin separation on a two-half clip (0.5 s silence + 0.5 s 1 kHz vs 4 kHz sine so CMVN preserves positive energy in the active half), and `sampleRate !== 16000` error. Confirm failure.
- **Edit:** Create `speaker-embedding-port.ts` and `kaldi-fbank.ts` following exact 5-step Kaldi pipeline above.
- **Check:** `bun --cwd packages/overlay-core exec vitest run src/kaldi-fbank.test.ts && bun --cwd packages/overlay-core run lint` → exit `0`.
- **Stop & escalate if:** Non-16000 Hz input is required — assert `sampleRate === 16000`.

### U2 — Implement `speaker-clusterer.ts` and `diarization-align.ts` (`Sonnet high` / `Hydrogen high`)

- **Read:** `packages/overlay-core/src/session-context.ts:17-65`
- **TDD first:** Write `speaker-clusterer.test.ts` and `diarization-align.test.ts` covering all `### Edge cases` rows using orthogonal/perturbed 16-dim unit vectors and multi-speaker span fixtures. Confirm failure.
- **Edit:** Create `speaker-clusterer.ts` and `diarization-align.ts`.
- **Check:** `bun --cwd packages/overlay-core exec vitest run src/speaker-clusterer.test.ts src/diarization-align.test.ts && bun --cwd packages/overlay-core run lint` → exit `0`.
- **Stop & escalate if:** `VoiceId` or `SpeechEvent.words` shape differs from Issue `01`.

### U3 — Export the four subpaths in `package.json` and `tsdown.config.ts` (`Haiku high` / `Hydrogen low`)

- **Read:** `packages/overlay-core/package.json:13-105`, `packages/overlay-core/tsdown.config.ts:1-62`
- **TDD first:** Run `bun --cwd packages/overlay-core run build` as baseline.
- **Edit:** Add `./speaker-embedding-port`, `./kaldi-fbank`, `./speaker-clusterer`, and `./diarization-align` to `exports`, `publishConfig.exports`, and `tsdown.config.ts`.
- **Check:** `bun --cwd packages/overlay-core run build && bun --cwd packages/overlay-core run check-types && bun --cwd packages/overlay-core run lint` → exit `0`.
- **Stop & escalate if:** Any of those subpath names already exists.

## Acceptance criteria

- [ ] **AC1** `extractKaldiFbank80` produces `[frames, 80]` CMVN features with zero NaN/Inf across silence, impulse, and sine-wave inputs and throws on non-16000 Hz input.
- [ ] **AC2** `OnlineSpeakerClusterer` spawns `me:1` on first `>= 800 ms` turn, separates 5 orthogonal `them` voices, suppresses single-hit `mic` noise while confirming `me:2` on second hit (or strong `>= 2 s` turn), and caps at 12 clusters.
- [ ] **AC3** `parseSherpaDiarizationOutput` parses `sherpa-onnx` v1.13.8 stdout (with or without `confidence=`) and ignores headers and invalid spans.
- [ ] **AC4** `alignOfflineSpansToEvents` uses word intervals when present and `matchOfflineClustersToLive` preserves maximum-overlap live `VoiceId`s.

## Verification

```sh
bun --cwd packages/overlay-core run build
bun --cwd packages/overlay-core run check-types
bun --cwd packages/overlay-core run lint
bun --cwd packages/overlay-core run test
```

- **Before fix:** All three new test files fail (modules missing).
- **After fix:** All four commands exit `0`.

## Risks & gotchas

- **Fbank parity with `sherpa-onnx`:** Scaling `pcm16 / 32768`, `remove_dc_offset` before `preemphasis`, Povey window, and natural log match `kaldi-native-fbank` defaults; Issue `09` verifies embeddings directly against CAM++ ONNX output.
- **No voiceprint persistence:** Centroids stay in memory for one session only (ADR 0092).

# 10 — Implement Stage B post-call offline diarization refinement and Re-detect IPC

| Field                  | Value                                                                                                                                                     |
| ---------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **ID**                 | `10`                                                                                                                                                      |
| **Priority**           | `P1`                                                                                                                                                      |
| **Wave**               | `Wave 5`                                                                                                                                                  |
| **Risk**               | 🔴 High                                                                                                                                                   |
| **Depends on**         | `05`, `06`, `08`, `09`                                                                                                                                    |
| **Blocks**             | `11`                                                                                                                                                      |
| **Surface / Evidence** | `None (non-UI)`                                                                                                                                           |
| **Workers**            | `Sonnet high` (mka-to-wav + CLI runner + close/recap coordination) + `Haiku high` (shell staging scripts) — Antigravity: `Hydrogen high` + `Hydrogen low` |
| **Suggested branch**   | `feat/stage-b-offline-diarization`                                                                                                                        |

## Problem & evidence

Stage A live clustering assigns one `voiceId` per VAD segment and cannot use global clustering over the whole call. When a call saves two-track Opus `.mka` audio, Yui does not run `sherpa-onnx-offline-speaker-diarization` at close or on manual "Re-detect speakers…".

**Verified on HEAD (`55a1db7b`):**

- `apps/desktop/scripts/stage-engines.sh:36-58`: stages `sherpa-onnx-offline-websocket-server` and `libonnxruntime.dylib` from `sherpa-onnx v1.13.8`, leaving `sherpa-onnx-offline-speaker-diarization` out.
- `apps/desktop/src/main/transcription/sherpa-process.ts:64-83`: exposes `sherpaBinaryPath` and `sherpaLibraryPath`, with no helper for the diarization binary.
- `apps/desktop/src/main/call-audio/call-audio-store.ts:144-163` and `apps/desktop/src/shared/types/call-audio.ts:92-98,119`: resolves `<sessionDir>/audio/part-<n>/audio.mka` and `manifest.json`, where `part.tracks` is `CallAudioTrackInfo[]` (`{ track: "me" | "them", source, device }[]`) ordered matching the 0-based audio track index in `audio.mka`.
- `apps/desktop/src/main/session/session-manager.ts:491-569` and `apps/desktop/src/main/call-recap/call-recap-runner.ts:75-120`: run digest -> `callRecap.runAfterDigest(sessionId)` with no offline diarization step ahead of Recap.
- `apps/desktop/src/main/index.ts:488-545`: wires `CallRecapRunner` and `SessionManager`, with no `diarization:redetect` handler.

**Concrete failure:** Closing a saved multi-speaker call leaves Stage A's approximate live clusters unrefined, and clicking "Re-detect speakers…" in Call Replay has no main-process handler.

## Objective & scope

**Goal:** Stage `sherpa-onnx-offline-speaker-diarization`, decode each saved `.mka` track to a temp 16 kHz mono WAV via `mediabunny` + `opus-decoder`, run supervised offline diarization per track, align spans into `speakers.json` (`refined`) while preserving live renames and manual `overrides`, coordinate before Call Recap with bounded timeout fallback, and handle `diarization:redetect`.

**In scope:**

- Add `opus-decoder` (`^0.7.7` or latest 0.7.x resolving cleanly in `bun install`) to `apps/desktop/package.json` (`dependencies`; add `"opus-decoder"` to `ESM_ONLY_RUNTIME_DEPS` in `apps/desktop/electron.vite.config.ts` if its `package.json` is ESM-only) + refresh notices (`bun --cwd apps/desktop run notices`).
- Stage `sherpa-onnx-offline-speaker-diarization` in `stage-engines.sh`, update `setup-local-sherpa.sh:49` so the extraction guard checks **both** `sherpa-onnx-offline-websocket-server` and `sherpa-onnx-offline-speaker-diarization` (avoiding skipped extraction on existing dev runtimes), and export `sherpaDiarizationBinaryPath` in `sherpa-process.ts`.
- Create `apps/desktop/src/main/diarization/mka-to-wav.ts` + `.test.ts`: demux `.mka` track via `mediabunny` (`Input`, `MATROSKA`, `CustomSource` reading file ranges via `fs.promises.open` — identical to `mediabunny-decoder.ts:35-41`, avoiding any unverified `FilePathSource` API! — and `EncodedPacketSink.packets()`), decode Opus via `opus-decoder` (`new OpusDecoder()` -> `await decoder.ready` -> `decoder.decodeFrame(packet.data)` -> `{ channelData, samplesDecoded, sampleRate }`, `decoder.free()`), mix to mono if >1 ch, resample to 16 kHz (3:1 boxcar decimation for 48 kHz; linear interpolation for other rates; passthrough for 16 kHz), convert `Float32Array` -> `Uint8Array` PCM16LE bytes and pass to `encodeWav16(bytes, 16000)` (`packages/overlay-core/src/wav.ts:14`), write temp file in `os.tmpdir()`, delete in `finally`.
- Create `apps/desktop/src/main/diarization/offline-diarizer.ts` + `.test.ts`: spawn `sherpa-onnx-offline-speaker-diarization` with `DYLD_LIBRARY_PATH`, orphan PID record (`engine-record.ts`, using `port: 0` and engine name `"sherpa-diarization"`, plus `cleanupOrphanedEngine` at startup in `main/index.ts`), per-track timeout `Math.min(120_000, Math.max(30_000, Math.round(durationHours * 45_000)))`, and verified v1.13.8 CLI flags + `parseSherpaDiarizationOutput` (from Issue `05`).
- Create `apps/desktop/src/main/diarization/refinement-runner.ts` + `.test.ts`: single-flight queue, updates `speakers.json` via `writeSessionSpeakersRefinement` (which handles broadcasting `IPC_CHANNELS.sessionSpeakersChanged, sessionId`), and exposes `refineBeforeRecap` (awaited before `callRecap.runAfterDigest`; `regenerate()`/`ensurePending()` do not re-trigger refinement because they read existing `speakers.json` via `call-recap-input.ts`) and `redetect`.
- Hook `refineBeforeRecap` in `session-manager.ts` before `callRecap.runAfterDigest`, register `diarization:redetect` IPC + orphan cleanup + `will-quit` abort in `main/index.ts`.

**Out of scope:**

- Splitting a single `SpeechEvent` row in `events.jsonl` into multiple rows (dominant speaker per event only, per ADR 0092).
- Cross-call voiceprints.

## Solution design

### Files to touch

| Action | Path                                                          | Responsibility                                                                                                                                   |
| ------ | ------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| Modify | `apps/desktop/package.json`                                   | Add `opus-decoder` to `dependencies`                                                                                                             |
| Modify | `apps/desktop/electron.vite.config.ts`                        | Add `"opus-decoder"` to `ESM_ONLY_RUNTIME_DEPS` if ESM-only so main CJS build bundles it cleanly                                                 |
| Modify | `apps/desktop/scripts/setup-local-sherpa.sh`                  | Check both `sherpa-onnx-offline-websocket-server` and `sherpa-onnx-offline-speaker-diarization` in the extraction guard (`:49`)                  |
| Modify | `apps/desktop/scripts/stage-engines.sh`                       | Copy `sherpa-onnx-offline-speaker-diarization` into `engines/sherpa-onnx/bin/`, verify `arm64`, and add it to the `chmod 755` command (`:57`)    |
| Modify | `apps/desktop/src/main/transcription/sherpa-process.ts`       | Export `sherpaDiarizationBinaryPath(userData, resourcesPath?)`                                                                                   |
| Create | `apps/desktop/src/main/diarization/mka-to-wav.ts`             | Demux `.mka` track via `mediabunny` `CustomSource` + decode via `opus-decoder` -> temp 16 kHz mono WAV (`withTempTrackWav`)                      |
| Create | `apps/desktop/src/main/diarization/mka-to-wav.test.ts`        | Tests 48->16 kHz decimation, 24->16 kHz fallback, valid RIFF/WAVE header, temp cleanup on error via injected packet decoder seam                 |
| Create | `apps/desktop/src/main/diarization/offline-diarizer.ts`       | Supervised `sherpa-onnx-offline-speaker-diarization` child runner + `parseSherpaDiarizationOutput`                                               |
| Create | `apps/desktop/src/main/diarization/offline-diarizer.test.ts`  | Tests verified CLI args, timeout SIGKILL, non-zero exit, stdout parsing (`0.500 -- 2.100 speaker_00`) via `command` seam                         |
| Create | `apps/desktop/src/main/diarization/refinement-runner.ts`      | Single-flight `RefinementRunner` orchestrating decode -> diarize -> `alignOfflineSpansToEvents` -> `writeSessionSpeakersRefinement`              |
| Create | `apps/desktop/src/main/diarization/refinement-runner.test.ts` | Tests live-rename preservation, manual-override immutability, no-audio `skipped`, timeout fallback, async `redetect`, multi-part                 |
| Modify | `apps/desktop/src/main/session/session-manager.ts`            | Await optional `diarizationRefinement?.refineBeforeRecap(sessionId)` before `callRecap.runAfterDigest`                                           |
| Modify | `apps/desktop/src/main/session/session-manager.test.ts`       | Test `refineBeforeRecap` ordering ahead of `runAfterDigest` and fallback on failure                                                              |
| Modify | `apps/desktop/src/main/index.ts`                              | Cleanup orphan diarizer PID, instantiate `RefinementRunner`, pass to `SessionManager`, register `diarization:redetect` IPC, abort on `will-quit` |

### Contracts, interfaces and options

Verified `sherpa-onnx-offline-speaker-diarization` (`v1.13.8` C++ source) CLI & stdout:

```ts
// Exact cross-issue contracts (Issues 04, 05, 08):
// parseSherpaDiarizationOutput(stdout: string): OfflineDiarizationSpan[]
// alignOfflineSpansToEvents({ channel, partStartedAt, events, spans, existingLiveVoiceIds?, reservedVoiceIds? }): Record<string, VoiceId>
// writeSessionSpeakersRefinement(sessionsRoot, sessionId, (cur) => next, broadcast?): Promise<SessionSpeakers> (always broadcasts IPC_CHANNELS.sessionSpeakersChanged, sessionId when broadcast is provided)
// SessionSpeakers.refinement = { status: "not-started"|"running"|"complete"|"failed"|"skipped", coversParts: number[], attempts: number, lastError?: string, completedAt?: number, numSpeakersHint?: { me?: number|null; them?: number|null } }
// encodeWav16(pcm16Bytes: Uint8Array, sampleRate: number): Uint8Array (packages/overlay-core/src/wav.ts:14)

// Args (channel-specific numClusters from req.numSpeakersHint?.[channel]):
const hint = numSpeakersHint?.[channel] ?? null;
const args = [
  `--segmentation.pyannote-model=${segmentationModelPath}`,
  `--embedding.model=${embeddingModelPath}`,
  hint !== null && hint > 0
    ? `--clustering.num-clusters=${hint}`
    : `--clustering.cluster-threshold=${channel === "me" ? 0.65 : 0.55}`,
  wavPath,
];
// Stdout prints config header, "Started", then lines: "%.3f -- %.3f speaker_%02d" (parsed by parseSherpaDiarizationOutput from Issue 05).
// Track mapping: manifest.parts[i].tracks is CallAudioTrackInfo[] (`{ track: "me" | "them", source, device }[]`); channel at 0-based `.mka` audioTrack index `idx` is `part.tracks[idx].track`.
// Per-track timeout: `durationHours = (part.durationMs ?? 0) / 3_600_000`; `timeoutMs = Math.min(120_000, Math.max(30_000, Math.round(durationHours * 45_000)))`.
// `diarization:redetect` IPC validation: invalid `sessionId` throws `Error("diarization:redetect expects a valid session id")`; any non-null/defined `numSpeakersHint.me` or `.them` must be an integer in `1..12` (else throw `Error("diarization:redetect: invalid numSpeakersHint")`).
```

`RefinementRunner` (`refinement-runner.ts`):

- `refineBeforeRecap(sessionId: string): Promise<void>` — single-flight queued; never throws; checks `settings.speakerDiarizationEnabled`, `callAudioAvailable(manifest)`, `diarizationModelsInstalled(userData)`, and `existsSync(sherpaDiarizationBinaryPath(userData))`. Marks `refinement.status = "skipped"` if any prerequisite is absent; otherwise `"running"` -> `"complete"` (or `"failed"` + `lastError` on error/timeout).
- `redetect(req: DiarizationRedetectRequest): Promise<{ started: boolean }>` — validates `sessionId`, refuses (`{ started: false }`) if session is open (`endedAt === null`) or already queued/running; otherwise marks `refinement.status = "running"` with `numSpeakersHint`, broadcasts `session:speakers-changed`, enqueues background run, and immediately returns `{ started: true }`.
- `abortAll(): void` — aborts active `AbortController` and kills active child on `will-quit`.

### Edge cases

| Case                                                                                 | Expected behavior                                                                                                                                                                            |
| ------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Call saved no audio, diarization disabled, or binary/models missing                  | Writes `refinement.status = "skipped"`, returns immediately so Recap runs with zero delay                                                                                                    |
| Per-track offline diarizer times out or exits non-zero                               | Kills child (`SIGTERM` -> 3 s `SIGKILL`), deletes temp WAV in `finally`, writes `refinement.status = "failed"` + `lastError`, resolves so Recap still runs with live labels                  |
| User already renamed `them:1` -> `"Ana"` live and overrode segment `k` -> `"them:2"` | `alignOfflineSpansToEvents` maps offline clusters to live `VoiceId`s; `writeSessionSpeakersRefinement` updates only `refined` + `refinement`, preserving `labels`, `merges`, and `overrides` |
| `redetect` passes `numSpeakersHint: { them: 5 }`                                     | Applies `--clustering.num-clusters=5` to `them` track only; `me` track keeps default `--clustering.cluster-threshold=0.65`                                                                   |
| `.mka` Opus decodes at 48 kHz, 24 kHz, or stereo                                     | `resampleTo16kMono` handles 48 kHz (3:1), 16 kHz (copy), and arbitrary rates (linear interpolation) + mono downmix                                                                           |
| Multi-part call (`part-1`, `part-2`)                                                 | Iterates playable parts in ascending `index` order, passes accumulated `reservedVoiceIds` + live `VoiceId` map, stores `coversParts`                                                         |

### Existing code to reuse

- `apps/desktop/src/main/transcription/sherpa-process.ts:64-83,173-260`: reuse `sherpaRoot`, `sherpaLibraryPath`, `DYLD_LIBRARY_PATH`, and `apps/desktop/src/main/transcription/engine-record.ts:1-80` (`writeEngineRecord`/`removeEngineRecord`).
- `apps/desktop/src/main/call-recap/call-recap-runner.ts:51-120`: mirror single-flight queue, `AbortController` tracking, and `quitting` guard.
- `apps/desktop/src/main/transcription/transcription-service.ts:1015` (`encodeWav16`): reuse or mirror 44-byte RIFF/WAVE PCM16 header writer.

## Decisions

| Decision                                                                              | Chosen                                                                                       | Rejected                                                          | Owner         | Status       |
| ------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- | ----------------------------------------------------------------- | ------------- | ------------ |
| Decode `.mka` Opus tracks in main using `mediabunny` demux + `opus-decoder` (WASM)    | Pure Node, zero hidden BrowserWindow or FFmpeg binary, cross-platform                        | Bundling `ffmpeg` (~80 MB) or spawning a hidden Chromium renderer | agent-default | review-in-PR |
| Higher default `--clustering.cluster-threshold` on `me` (`0.65`) than `them` (`0.55`) | Matches `sherpa-onnx` semantics (larger = fewer clusters) to protect 1-person mic recordings | Equal `0.55` on `me` risks splitting single-user mic recordings   | agent-default | review-in-PR |

## Execution units

### U1 — Update staging scripts, `sherpa-process.ts`, and implement `mka-to-wav.ts` (`Sonnet high` / `Hydrogen high`)

- **Read:** `apps/desktop/package.json:36-75`, `apps/desktop/electron.vite.config.ts:40-60`, `apps/desktop/scripts/stage-engines.sh:30-65`, `apps/desktop/scripts/setup-local-sherpa.sh:45-62`, `apps/desktop/src/main/transcription/sherpa-process.ts:60-88`, `apps/desktop/src/main/call-audio/call-audio-store.ts:140-175`, `packages/overlay-core/src/wav.ts:1-35`, `apps/desktop/src/renderer/src/features/replay/engine/mediabunny-decoder.ts:1-60`
- **TDD first:** Create `mka-to-wav.test.ts` testing `resampleTo16kMono` (48->16 kHz, 24->16 kHz, stereo->mono), RIFF/WAVE 16 kHz PCM16 header via `encodeWav16`, and temp WAV deletion on error. Confirm failure.
- **Edit:** Add `opus-decoder` to `apps/desktop/package.json` (`bun install` + `bun --cwd apps/desktop run notices`; add to `ESM_ONLY_RUNTIME_DEPS` in `electron.vite.config.ts` if ESM-only), update `setup-local-sherpa.sh`, `stage-engines.sh`, `sherpa-process.ts`, and create `mka-to-wav.ts` using `mediabunny`'s `CustomSource` over `fs.promises.open` + `EncodedPacketSink.packets()`.
- **Check:** `bun --cwd apps/desktop run build && bun --cwd apps/desktop exec vitest run src/main/diarization/mka-to-wav.test.ts` → exit `0`.
- **Stop & escalate if:** `mediabunny` fails to bundle in `electron-vite` main CJS output or `opus-decoder` WASM fails to initialize in Node.

### U2 — Implement `offline-diarizer.ts` and `refinement-runner.ts` (`Sonnet high` / `Hydrogen high`)

- **Read:** `apps/desktop/src/main/transcription/sherpa-process.ts:173-260`, `apps/desktop/src/main/transcription/engine-record.ts:1-80`, `apps/desktop/src/main/call-audio/call-audio-store.ts:140-175`
- **TDD first:** Create `offline-diarizer.test.ts` (injectable `command` seam) and `refinement-runner.test.ts` covering all 6 rows in `### Edge cases`. Confirm failure.
- **Edit:** Create `offline-diarizer.ts` and `refinement-runner.ts`.
- **Check:** `bun --cwd apps/desktop exec vitest run src/main/diarization/` → exit `0`.
- **Stop & escalate if:** `writeSessionSpeakersRefinement` (Issue `04`) or `alignOfflineSpansToEvents` (Issue `05`) has an incompatible signature.

### U3 — Wire close/recap coordination and `diarization:redetect` IPC (`Sonnet medium` / `Hydrogen medium`)

- **Read:** `apps/desktop/src/main/session/session-manager.ts:490-570`, `apps/desktop/src/main/session/session-manager.test.ts:1-90`, `apps/desktop/src/main/index.ts:488-550,1205-1225`
- **TDD first:** Add test in `session-manager.test.ts` verifying `refineBeforeRecap` runs before `callRecap.runAfterDigest` and that refinement failure still triggers `runAfterDigest`. Confirm failure.
- **Edit:** Wire `RefinementRunner` into `session-manager.ts` and `main/index.ts` (including startup `cleanupOrphanedEngine` for `"sherpa-diarization"`, `diarization:redetect` IPC handler, and `will-quit` abort).
- **Check:** `bun --cwd apps/desktop run build && bun --cwd apps/desktop exec vitest run src/main/diarization/ src/main/session/` → exit `0`.
- **Stop & escalate if:** `diarization:redetect` is already registered elsewhere in `main/index.ts`.

## Acceptance criteria

- [ ] **AC1** `stage-engines.sh` stages `sherpa-onnx-offline-speaker-diarization` beside the websocket server and `sherpaDiarizationBinaryPath` resolves bundled-first then dev runtime.
- [ ] **AC2** `mka-to-wav.ts` decodes Opus `.mka` tracks to valid 16 kHz mono PCM16 temp WAV files and always deletes temp files in `finally`.
- [ ] **AC3** `offline-diarizer.ts` invokes `sherpa-onnx-offline-speaker-diarization` with verified `--clustering.cluster-threshold` / `--clustering.num-clusters` flags, orphan PID cleanup, per-track timeout kill, and `parseSherpaDiarizationOutput`.
- [ ] **AC4** `RefinementRunner` runs before Recap on saved calls, preserves live `labels`/`merges`/`overrides`, falls back cleanly on error/timeout/no-audio, and handles async `diarization:redetect`.

## Verification

```sh
bun --cwd packages/overlay-core run build
bun --cwd apps/desktop run build
bun --cwd apps/desktop run check-types
bun --cwd apps/desktop exec vitest run src/main/diarization/ src/main/session/ src/main/call-recap/
bun --cwd apps/desktop exec bun scripts/generate-notices.ts --check
bun run lint
```

- **Before fix:** New diarization tests fail (modules missing); `session-manager` skips offline refinement before Recap.
- **After fix:** All six commands exit `0`.

## Risks & gotchas

- **CLI flag spelling (`--clustering.cluster-threshold`):** Verified against `k2-fsa/sherpa-onnx@v1.13.8` source; do NOT shorten to `--clustering.threshold`.
- **Archive verification on macOS arm64:** Confirm `sherpa-onnx-v1.13.8-osx-arm64-shared-no-tts.tar.bz2` contains `bin/sherpa-onnx-offline-speaker-diarization` during `setup-local-sherpa.sh`; if absent from `no-tts`, record as blocker and inspect `shared`.

# 09 — Implement Stage A live speaker clustering via WASM embedding worker in TranscriptionService

| Field                  | Value                                                                                                                                                       |
| ---------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **ID**                 | `09`                                                                                                                                                        |
| **Priority**           | `P0`                                                                                                                                                        |
| **Wave**               | `Wave 4`                                                                                                                                                    |
| **Risk**               | 🔴 High                                                                                                                                                     |
| **Depends on**         | `05`, `08`                                                                                                                                                  |
| **Blocks**             | `10`, `11`                                                                                                                                                  |
| **Surface / Evidence** | `None (non-UI)`                                                                                                                                             |
| **Workers**            | `Sonnet high` (worker + TranscriptionService concurrency/lifecycle + tests) + `Haiku high` (package/wiring) — Antigravity: `Hydrogen high` + `Hydrogen low` |
| **Suggested branch**   | `feat/stage-a-live-speaker-clustering`                                                                                                                      |

## Problem & evidence

`TranscriptionService.pump()` currently decodes each VAD segment through Parakeet and emits a `SpeechEvent` with only channel-based `speaker: "me" | "them"` and no `voiceId`, so live multi-speaker calls collapse every voice into one speaker until post-call review.

**Verified on HEAD (`55a1db7b`):**

- `apps/desktop/src/main/transcription/transcription-service.ts:985-1085` (`pump`): `segment.pcm16` is a `Uint8Array` (little-endian 16-bit PCM bytes, verified at `:1015` where `encodeWav16` takes `Uint8Array`); calls `run.port.transcribe(...)` (`:1014-1017`), `speechFromTranscription(...)` (`:1035-1077`), and `appendAndBroadcast(event)` (`:1079`).
- `apps/desktop/electron.vite.config.ts:43-58`: builds `main` as CommonJS into `out/main/index.js` with `externalizeDepsPlugin({ exclude: ESM_ONLY_RUNTIME_DEPS })` and has no worker entry yet.
- `apps/desktop/src/main/index.ts:677-695`: constructs `TranscriptionService` without any diarizer dependency.
- `apps/desktop/package.json:36-82`: has no `onnxruntime-web` dependency yet.

**Concrete failure:** During a live 5-person call (or multi-person room mic), Parakeet produces speech events with no `voiceId`, so live bubbles merge across speakers and live Ask sees undifferentiated `them:` lines.

## Objective & scope

**Goal:** Run Stage A live speaker clustering on both `mic` and `system` channels in parallel with Parakeet inside `TranscriptionService.pump()` using an `onnxruntime-web` WASM worker over the pinned CAM++ ONNX model, stamping `event.voiceId` right after `speechFromTranscription` keeps a non-echo event, with zero added transcription blocking or stall risk.

**In scope:**

- Add `onnxruntime-web` (`^1.22.0` or latest 1.x resolving cleanly in `bun install`) to `apps/desktop/package.json` (`dependencies`, since main loads it at runtime per `CLAUDE.md`) and refresh notices (`bun --cwd apps/desktop run notices`).
- Create `apps/desktop/src/main/diarization/embedding-worker.ts`: Node `worker_threads` worker initialized via `workerData: { modelPath: string }` using `onnxruntime-web` (`ort.env.wasm.numThreads = 1` to avoid `SharedArrayBuffer` issues in `worker_threads`), running `extractKaldiFbank80(pcm16, 16000)` and `InferenceSession.create(modelPath, { executionProviders: ["wasm"] })`, returning L2-normalized `Float32Array` embeddings.
- Create `apps/desktop/src/main/diarization/live-diarizer.ts` + `.test.ts`: `LiveDiarizer` accepting an optional injected `port?: SpeakerEmbeddingPort` (defaulting to a worker-backed `SpeakerEmbeddingPort` around `embedding-worker.ts`), owning per-channel `OnlineSpeakerClusterer` (`me` and `them`), `350 ms` soft timeout, lazy worker startup + max-1 crash restart per session, and clean `dispose()`.
- Integrate optional `liveDiarizer` into `TranscriptionService.pump()` (kicking off `extractEmbedding` in parallel with Parakeet, then after `speechFromTranscription` returns a kept non-echo `event`, calling `assign(segment.channel, embedding, durationMs)` and attaching `voiceId` onto the `SpeechEvent` before `appendAndBroadcast`).
- Wire `LiveDiarizer` in `apps/desktop/src/main/index.ts`, reading `settings.get().speakerDiarizationEnabled && diarizationModelsInstalled(userData)` fresh on each `onSessionStarted`.

**Out of scope:**

- Modifying `speech-from-transcription.ts` (unnecessary: `pump()` attaches `voiceId` after `speechFromTranscription` confirms non-echo speech).
- Stage B post-call offline diarization (`sherpa-onnx-offline-speaker-diarization`) — owned by Issue `10`.
- Persisting speaker centroids/embeddings across calls (strictly in-memory per session per ADR 0092).

## Solution design

### Files to touch

| Action | Path                                                                | Responsibility                                                                                                                                                                                   |
| ------ | ------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Modify | `apps/desktop/package.json`                                         | Add `onnxruntime-web` to `dependencies`                                                                                                                                                          |
| Modify | `apps/desktop/electron.vite.config.ts`                              | Add `main.build.rollupOptions.input` entry `"embedding-worker": resolve("src/main/diarization/embedding-worker.ts")` beside `index` so `out/main/embedding-worker.js` is built deterministically |
| Create | `apps/desktop/src/main/diarization/embedding-worker.ts`             | Worker thread (`workerData: { modelPath }`) computing `extractKaldiFbank80` + `onnxruntime-web` CAM++ inference                                                                                  |
| Create | `apps/desktop/src/main/diarization/live-diarizer.ts`                | `LiveDiarizer` owning worker-backed (or injected) `SpeakerEmbeddingPort`, per-channel `OnlineSpeakerClusterer`, 350 ms deadline, session lifecycle                                               |
| Create | `apps/desktop/src/main/diarization/live-diarizer.test.ts`           | Unit tests with injected fake `SpeakerEmbeddingPort`: 2-voice clustering, timeout -> null, crash recovery, sessionId preserve vs reset                                                           |
| Modify | `apps/desktop/src/main/transcription/transcription-service.ts`      | Parallel `extractEmbedding` in `pump()`, commit via `assign` only when `event && !event.echo`, attach `voiceId`, call `onSessionStarted` in `start()`                                            |
| Modify | `apps/desktop/src/main/transcription/transcription-service.test.ts` | Test `voiceId` stamped on `them`/`me`, dropped/echo non-pollution, slow/failing diarizer non-blocking                                                                                            |
| Modify | `apps/desktop/src/main/index.ts`                                    | Instantiate `LiveDiarizer`, pass to `TranscriptionService`, dispose on `will-quit`                                                                                                               |

### Contracts, interfaces and options

```ts
// Exact contracts from Issues 01, 05, 08:
// SpeakerEmbeddingPort = { extract(pcm16: Int16Array, sampleRate: number, signal?: AbortSignal): Promise<Float32Array | null> }
// extractKaldiFbank80(pcm16: Int16Array, sampleRate = 16000) -> { frames: number; bins: 80; data: Float32Array }; l2Normalize(vec): Float32Array (both from @invisible-assistant/overlay-core/kaldi-fbank & speaker-embedding-port)
// OnlineSpeakerClusterer({ channel: "me" | "them" }) -> .assign(embedding: Float32Array, durationMs: number): VoiceId | undefined
// diarizationModelsInstalled(userData: string): boolean; diarizationModelPath(userData: string, role: "embedding" | "segmentation"): string

// apps/desktop/src/main/diarization/live-diarizer.ts
export interface LiveDiarizerOptions {
  /** Resolves whether live diarization is enabled + model path at session start. */
  resolveConfig: () => { enabled: boolean; modelPath: string | null };
  /** Injectable test seam; defaults to worker_threads adapter spawning join(__dirname, "embedding-worker.js"). */
  createPort?: (modelPath: string) => SpeakerEmbeddingPort & { dispose(): Promise<void> };
  timeoutMs?: number; // default 350
}
export interface LiveDiarizer {
  onSessionStarted(sessionId: string): void;
  /** Takes raw PCM16LE bytes (`segment.pcm16: Uint8Array`); skips if `durationMs < 400`, converts copied bytes to `Int16Array`, and extracts with 350 ms soft deadline. */
  extractEmbedding(
    pcm16Bytes: Uint8Array,
    sampleRate: number,
    durationMs: number,
    signal?: AbortSignal,
  ): Promise<Float32Array | null>;
  assign(
    channel: "mic" | "system",
    embedding: Float32Array | null,
    durationMs: number,
  ): VoiceId | undefined;
  dispose(): Promise<void>;
}
```

Exact worker protocol & runtime rules (`embedding-worker.ts`):

- Spawned via `new Worker(join(__dirname, "embedding-worker.js"), { workerData: { modelPath } })` (with `onnxruntime-web` externalized in `node_modules` so its sibling `.wasm` binaries resolve directly from `node_modules/onnxruntime-web/dist/` — no `asarUnpack` needed unless packaging fails, in which case stop & escalate).
- Inside worker: `import * as ort from "onnxruntime-web"`; set `ort.env.wasm.numThreads = 1`; `InferenceSession.create(modelPath, { executionProviders: ["wasm"] })`.
- Byte-to-sample conversion in `LiveDiarizer.extractEmbedding`: `if (durationMs < 400 || pcm16Bytes.byteLength < 800) return null; const copy = pcm16Bytes.slice(); const pcm16 = new Int16Array(copy.buffer, copy.byteOffset, Math.floor(copy.byteLength / 2));` (copy keeps `segment.pcm16` intact for Parakeet's `encodeWav16`).
- Single in-flight guard in worker adapter: if a previous request timed out and the worker is still busy, `extractEmbedding` resolves `null` immediately (`diarization.liveSkipped`, `reason: "worker-busy"`) and drops late replies matching expired `id`s rather than piling up a backlog.
- Worker restart counter (`maxRestarts = 1`) resets on each `onSessionStarted(sessionId)` call (so a new part or session gets a fresh restart budget). `onSessionStarted` also re-reads `resolveConfig()`: if `modelPath` changed (e.g., models downloaded between sessions) or `enabled` flipped to `false`, dispose the old worker so the next `extractEmbedding` spawns cleanly with the new `modelPath` (or skips when disabled).
- Inside worker: `fbank = extractKaldiFbank80(pcm16, sampleRate)`; if `fbank.frames === 0` reply `{ id, embedding: null }`; `tensor = new ort.Tensor("float32", fbank.data, [1, fbank.frames, 80])`; `out = await session.run({ [session.inputNames[0]]: tensor })`; reply `{ id, embedding: l2Normalize(out[session.outputNames[0]].data as Float32Array) }`.
- Channel mapping inside `LiveDiarizer.assign`: `"mic" -> meClusterer`, `"system" -> themClusterer`.
- Logging (`apps/desktop/src/main/observability/log.ts`): `log("info", "diarization.liveAssigned", { channel, voiceId, durationMs, latencyMs })` and `log("warn", "diarization.liveSkipped", { channel, reason })` — never log transcript text.

### Edge cases

| Case                                                                      | Expected behavior                                                                                                                                         |
| ------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Diarization model not downloaded or `speakerDiarizationEnabled === false` | `extractEmbedding` resolves `null` in `< 1 ms`; `SpeechEvent` emitted with `voiceId: undefined`                                                           |
| Parakeet drops segment (keystroke/hallucination) or flags `echo: true`    | `assign(...)` is NOT called; extracted embedding is discarded so noise/echo never creates a ghost speaker                                                 |
| Worker takes > `350 ms` or throws/exits unexpectedly                      | Soft timeout resolves `null`, `SpeechEvent` emits immediately without `voiceId`, logs `diarization.liveSkipped`, worker restarts at most once per session |
| Session resumed as Part 2 (`sessionId` unchanged)                         | `onSessionStarted(sessionId)` keeps existing in-memory `me`/`them` clusterers so `them:1` stays `them:1` across parts                                     |
| New session starts (`sessionId` changed)                                  | Both `OnlineSpeakerClusterer` instances reset cleanly; no centroids leak across calls                                                                     |
| App quits (`will-quit`)                                                   | `liveDiarizer.dispose()` terminates the worker cleanly                                                                                                    |

### Existing code to reuse

- `apps/desktop/src/main/transcription/transcription-service.ts:985-1085` (`pump`): start `extractPromise` right beside `run.port.transcribe(...)` (`:1014`), await `extractPromise` only if `event && !event.echo`, attach `event.voiceId` before `appendAndBroadcast(event)` (`:1079`).
- `apps/desktop/src/main/observability/log.ts:1-60`: reuse structured `log(...)` helper.
- `apps/desktop/src/main/transcription/transcription-service.test.ts:1-120`: mirror fake port test harness.

## Decisions

| Decision                                                                                                              | Chosen                                                                                            | Rejected                                                                                    | Owner         | Status       |
| --------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- | ------------- | ------------ |
| Extract in parallel with Parakeet, commit to clusterer only after `speechFromTranscription` keeps non-echo text       | Zero added wall-clock latency AND zero cluster pollution from hallucinations/echo                 | Extracting after Parakeet adds latency; committing before filter spawns ghost speakers      | agent-default | settled      |
| `onnxruntime-web` single-threaded WASM SIMD (`numThreads = 1`) in Node `worker_threads` behind `SpeakerEmbeddingPort` | Avoids Electron 44 N-API crash and `SharedArrayBuffer` issues; cross-platform with zero C++ build | `sherpa-onnx-node` fails in Electron 44; custom C++ helper adds per-OS build/signing burden | agent-default | review-in-PR |

## Execution units

### U1 — Add `onnxruntime-web` and implement `embedding-worker.ts` + `live-diarizer.ts` (`Sonnet high` / `Hydrogen high`)

- **Read:** `apps/desktop/package.json:36-55`, `apps/desktop/electron.vite.config.ts:1-60`, `apps/desktop/src/main/observability/log.ts:1-60`
- **TDD first:** Create `live-diarizer.test.ts` with injected `createPort` fake asserting: 2 distinct voices get `them:1`/`them:2`, timeout >350 ms resolves `null`, worker error degrades cleanly with max-1 restart, same `sessionId` keeps clusters while new `sessionId` resets them. Confirm failure.
- **Edit:** Add `onnxruntime-web` to `apps/desktop/package.json` (`bun install` + `bun --cwd apps/desktop run notices`), add the `"embedding-worker"` Rollup input to `apps/desktop/electron.vite.config.ts`, and implement `embedding-worker.ts` + `live-diarizer.ts`.
- **Check:** `bun --cwd apps/desktop run build && bun --cwd apps/desktop exec vitest run src/main/diarization/live-diarizer.test.ts` → exit `0`.
- **Stop & escalate if:** `electron-vite build` fails to emit `out/main/embedding-worker.js`, `onnxruntime-web` fails to locate `.wasm` in Node `worker_threads`, or `generate-notices.ts --check` fails.

### U2 — Integrate `LiveDiarizer` into `TranscriptionService.pump()` and `main/index.ts` (`Sonnet high` / `Hydrogen high`)

- **Read:** `apps/desktop/src/main/transcription/transcription-service.ts:205-260,424-475,718-760,985-1090`, `apps/desktop/src/main/transcription/transcription-service.test.ts:1-120`, `apps/desktop/src/main/index.ts:675-715,1115-1145,1205-1225`
- **TDD first:** Add tests in `transcription-service.test.ts` verifying: (1) kept non-echo `them` and `me` segments receive `voiceId`, (2) dropped hallucination and `echo: true` segments do NOT call `assign`, (3) a slow/failing diarizer never delays or fails transcription. Confirm failure.
- **Edit:** Wire optional `liveDiarizer` into `TranscriptionService` and instantiate/dispose it in `apps/desktop/src/main/index.ts` (`resolveConfig` reads `settings.get().speakerDiarizationEnabled` and `diarizationModelsInstalled(userData)`).
- **Check:** `bun --cwd apps/desktop exec vitest run src/main/transcription/transcription-service.test.ts` → exit `0`.
- **Stop & escalate if:** Existing `transcription-service.test.ts` cases fail due to timing or non-optional `liveDiarizer`.

### U3 — Build, typecheck, lint & notice verification (`Sonnet medium` / `Hydrogen medium`)

- **Read:** Full branch diff against `AC1..AC4`.
- **Edit:** Fix any issue within `### Files to touch` and re-run `## Verification`.
- **Check:** All commands in `## Verification` exit `0`.
- **Stop & escalate if:** `electron-vite build` or `generate-notices.ts --check` fails.

## Acceptance criteria

- [ ] **AC1** `TranscriptionService.pump()` extracts embeddings in parallel with Parakeet decode and stamps `event.voiceId` for kept, non-echo segments on both `mic` and `system`.
- [ ] **AC2** Dropped hallucinations, low-confidence segments, and `echo: true` mic turns never enter `OnlineSpeakerClusterer`.
- [ ] **AC3** Missing model, disabled setting, >350 ms timeout, or worker crash degrades silently to `voiceId: undefined` with zero impact on transcription health.
- [ ] **AC4** `electron-vite build`, `check-types`, `lint`, unit tests, and `generate-notices.ts --check` all exit `0`.

## Verification

```sh
bun --cwd packages/overlay-core run build
bun --cwd apps/desktop run build
bun --cwd apps/desktop run check-types
bun --cwd apps/desktop exec vitest run src/main/diarization/live-diarizer.test.ts src/main/transcription/transcription-service.test.ts
bun --cwd apps/desktop exec bun scripts/generate-notices.ts --check
bun run lint
```

- **Before fix:** `live-diarizer.test.ts` fails (missing module); `transcription-service.test.ts` emits `SpeechEvent` without `voiceId`.
- **After fix:** All six commands exit `0`.

## Risks & gotchas

- **Never detach `segment.pcm16.buffer`:** Always `.slice()` before `postMessage` to the worker so Parakeet's `encodeWav16(segment.pcm16, ...)` never reads a detached buffer.
- **CAM++ tensor shape verification:** Verify `session.inputNames[0]` and `[1, T, 80]` shape against the downloaded CAM++ `.onnx` file during local smoke/Phase 4 bench; log exact tensor error in worker if mismatch occurs.

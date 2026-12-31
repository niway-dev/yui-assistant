---
title: Audio and transcription
description: Microphone and system-audio capture, local Parakeet transcription, health and gaps, live captions, and opt-in call audio recording.
lastVerified: 2026-12-30
paths:
  - apps/desktop/src/main/capture
  - apps/desktop/src/main/transcription
  - apps/desktop/src/main/call-audio
  - apps/desktop/src/shared/models
  - apps/desktop/scripts/stage-engines.sh
  - apps/desktop/scripts/setup-local-sherpa.sh
  - apps/desktop/scripts/build-sherpa-from-source.sh
  - apps/desktop/scripts/sherpa-build-reusable.sh
  - apps/desktop/scripts/patches/sherpa-onnx-v1.13.8-loopback.patch
  - apps/desktop/scripts/setup-local-llama.sh
  - apps/desktop/e2e/capture.spec.ts
  - apps/desktop/src/renderer/src/features/capture
  - apps/desktop/src/renderer/src/features/transcription
  - apps/desktop/src/renderer/src/features/recording
  - packages/overlay-core/src/vad.ts
  - packages/overlay-core/src/transcription-health.ts
  - packages/overlay-core/src/transcript-filter.ts
---

## What it does

During a call Yui captures the microphone and system audio, transcribes them locally into a
channel-labelled transcript, and shows one honest health state and optional live captions. It can
also record the call's two audio tracks locally when the person opts in. Transcription never uses a
cloud provider; only the local Parakeet engine exists.

## How it works

- Capture opens the microphone and system loopback channels selected by the session's `audioMode`.
  On macOS system audio uses ScreenCaptureKit by disabling Chromium's CoreAudio Tap backend before
  `app` is ready (`system-audio-strategy.ts`), so it uses Screen Recording permission already
  checked. Only microphone and screen permissions are modelled; a real `NotAllowedError` marks the
  channel denied regardless of the pre-check.
- The engine is **Parakeet TDT 0.6B v3 int8** through the `sherpa-onnx` server child process
  (`sherpa-process.ts`, `sherpa-transcription.ts`). It auto-detects language across the 25 catalogued
  languages; the app sends no language argument. The catalog lives in
  `src/shared/models/parakeet-catalog.json`.
- Executables ship inside the signed app under `Contents/Resources/engines/` (`extraResources`).
  `stage-engines.sh` copies `llama-server` and the `sherpa-onnx` binaries
  (`sherpa-onnx-offline-websocket-server`, `sherpa-onnx-offline-speaker-diarization`, and
  `libonnxruntime.dylib`) from pinned versions, refuses a missing or non-arm64 file, and refuses
  any sherpa-onnx build without the loopback `BUILD.json` record. `build-sherpa-from-source.sh`
  builds sherpa-onnx `v1.13.8` from pinned source with a loopback-only patch (`127.0.0.1`,
  replacing upstream's `0.0.0.0` bind). Only weights are downloaded: `model-download.ts` streams to
  `.partial`, resumes with `Range`, verifies SHA-256, then renames. Development setup scripts build
  the same engines into `userData`.
- `transcription-service.ts` runs one session run with a FIFO queue and an engine child per
  generation. Child exit or wedge restarts with backoff (1 s, 5 s, 15 s; more than three restarts in
  five minutes becomes `down`); the in-flight segment retries once, then becomes a gap. Each decode
  has a deadline of `4 s + 0.5 × audio seconds`, capped at 10 s; two timeouts restart the child.
  Startup reaps identity-checked orphans.
- RMS VAD segments the stream (`packages/overlay-core/src/vad.ts`). The Parakeet speech gate is the
  mean per-token `ys_log_probs`: a segment below **-0.3** is dropped before the transcript, logging
  the reason and score (`transcription.segmentDropped`) and no text.
- `packages/overlay-core/src/transcription-health.ts` derives one `TranscriptionHealth`
  (`starting`, `live`, `degraded`, `recovering`, `down`, `paused`, `stopped`) in main; widget,
  thread and Ask preparation read it. "Listening" means live: engine ready and frames arriving on
  every wanted channel. `down` outranks every widget status; `degraded` decays after 60 s.
- Lost audio is a durable `gap` event (`session-context.ts` / `event-log.ts`) with channel,
  duration and a closed-set reason; adjacent gaps on one channel within 2 s coalesce. Filter drops
  are not gaps. Gaps render in the live thread, `transcript.md` and the digest transcript.
- Live captions (`main/transcription/live-captions.ts`) re-decode the open segment about every
  600 ms on the same engine and show a provisional line the final replaces. The setting is on by
  default (opt-out in Settings); previews never enter the transcript/prompts, wait only when no
  final/Ask is waiting, are dropped when stale, and two consecutive failures disable them for that
  generation.
- Call audio (`main/call-audio/call-audio-store.ts`, shared contract `src/shared/types/call-audio.ts`)
  writes two mono Opus tracks (0 = me/mic, 1 = them/system) into
  `sessions/<id>/audio/part-N/audio.mka` with `peaks.bin` and `manifest.json`; it is off by default,
  opt-in with a consent sheet, overridable per profile (`never` wins), stays local, and is never
  model input. Export refuses the native save dialog while a session is active.

## Decisions

- **One local transcription engine: Parakeet v3 through sherpa-onnx.** _Why:_ v3 covers 25 languages,
  measured better than Whisper on tested languages at lower latency, and its own confidence signal
  replaced the old speech gate. _Rejected:_ keeping Whisper as a second engine or engine picker.
  _Reopen when:_ a replacement engine matches/beats it on this repository's benchmarks and has a
  calibrated speech gate.
- **Engines ship inside the signed app; only weights are downloaded.** _Why:_ one signed bundle
  avoids quarantined downloaded executables and app/engine version drift; weights are large and
  chosen by the person. _Rejected:_ downloading engines from R2, requiring Ollama, or bundling
  weights. _Reopen when:_ the release platform matrix grows beyond macOS arm64 or an engine becomes
  platform-specific in a way bundling cannot cover.
- **macOS system audio stays under Screen Recording permission.** _Why:_ CoreAudio Tap needs a third
  permission Electron 44 cannot check/request and blocks dev-from-terminal capture; the existing
  two-permission model stays honest. _Rejected:_ modelling a third "unknown until tried" permission
  or a runtime fallback. _Reopen when:_ Electron gains check/request APIs for System Audio Recording.
- **The confidence threshold is the speech gate, not energy/VAD.** _Why:_ energy VAD let keystrokes
  and noise through and no-speech probabilities measured inert; mean token log-prob below -0.3 was
  measured on real clips. _Rejected:_ Silero VAD inside whisper-server (removed with Whisper) or a
  no-speech-probability branch. _Reopen when:_ an engine exposes a different calibrated signal and a
  measurement establishes a threshold.
- **The engine is supervised inside the session run; health is one main-derived state; lost audio is
  a durable gap.** _Why:_ a child crash should restart without losing the run, every surface must
  show the same truth, and silence from lost audio must not read as "nobody spoke". _Rejected:_
  failing the session on child exit, per-surface health derivation, or silently dropping loss.
  _Reopen when:_ supervision limits cut off real conversations, or a new health state is needed.
- **Live captions re-decode the open segment and ship on by default.** _Why:_ the engine decodes
  far faster than speech, so the same engine can show text before the 560 ms pause; the M5
  contention bench (PR #358) measured previews on minus off adding -13 ms at p95 (under the 250 ms
  limit), so live listening ships enabled out of the box while keeping the Settings toggle for
  opt-out; previews must never delay a final or enter saved text. _Rejected:_ shorter silence cuts
  (hurts accuracy), a streaming-native model, a second engine process, or keeping the setting off by
  default. _Reopen when:_ the added final wait exceeds 250 ms at p95 in the app or slower Macs, or
  revised words distract more than they help.
- **Call audio is two separate Opus tracks, opt-in, local, and never model input.** _Why:_ separate
  channels preserve speaker attribution and enable mute/solo; consent and local storage protect
  privacy; transcripts stay the source for answers. _Rejected:_ a mixed file, cloud audio storage,
  or audio export during a live session (native dialog leaks). _Reopen when:_ a platform only
  exposes mixed audio, a cloud feature needs audio with explicit consent, or WebCodecs fails.

## Gotchas

- Live captions are on by default (opt-out in Settings) and were only checked with synthetic speech
  on a Mac mini, not in a real call, with a real microphone or in a screen share. Previews can add
  about 25 ms to a colliding final's p95 in the engine-only bench; the app was not measured.
- Engines are macOS arm64 only; `stage-engines.sh` fails on missing/non-arm64 files or a
  sherpa-onnx directory lacking the loopback `BUILD.json`. The sherpa-onnx binaries are built from
  pinned, patched source; `libonnxruntime.dylib` stays the prebuilt library upstream's CMake
  downloads (SHA-256 pinned in upstream's cmake file, not rebuilt here).
- Windows/Linux capture and local models are unverified; macOS system audio needs Screen Recording
  granted to the responsible process. The attempt is the truth over the pre-check.
- Never log caption/transcript text; caption logs carry numbers only and segment drops carry the
  reason/score without text. Do not add a second health derivation in the renderer.
- `SessionSettings.transcriptionModelId` remains for old Whisper sessions; stored `local-whisper`
  migrates to `local-parakeet` on read, and `gemini-live` is listed but unimplemented.
- Hardware e2e specs (`capture.spec.ts`, `transcription-replay.spec.ts`) are manual and not in CI.

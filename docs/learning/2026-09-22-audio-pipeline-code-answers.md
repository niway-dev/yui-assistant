# Audio pipeline — what the code actually does (2026-09-22)

Answers to the handoff's §10 questions, each checked against this repository at
`be7476d` (main, with PR #59 merged). Written before any spike code, so the
spike argues against facts rather than assumptions.

## State and documentation

**1. Language is locked to English, and the UI selector is inert.**
`TRANSCRIPTION_LANGUAGE = "en"` (`apps/desktop/src/shared/types/ai.ts:34`) is
sent on every request (`whisper-server-transcription.ts:30`). Home renders a
`Select` whose only option is that constant, with an empty `onChange`
(`home-page.tsx:555-567`). So there is no per-session language choice to close;
adding Spanish means unlocking this constant, not building a selector. The Flit
analysis's EN+ES targets are aspirational, not current behaviour.

**2. Reasoning is hybrid, and each surface resolves its own provider.**
`REASONING_MODES = ["gemini", "local-llama"]`
(`packages/overlay-core/src/reasoning-selection.ts:23`). Ask uses the live
session's mode (Home's choice, then Settings); Digest and Recap read the global
settings only (`apps/desktop/src/main/index.ts:331-341`,
`buildDigestProviderResolver`). That is why the 2026-09-22 session, which
answered with Qwen locally, still failed its digest with "No Gemini API key".

**3. The `--vad` change is measured and recorded.** PR #59, ADR-0016,
`docs/learning/2026-09-22-silero-vad-gate.md`, and a [progress-log entry](https://github.com/csdev19/invisible-assistant/blob/f1b179aa46f89f0cd79d9130a8aebabaea537553/docs/progress.md#silero-vad-gate-against-invented-thank-you-2026-09-22).
Measured: 0 of 8 synthetic non-speech clips invented text (6 did before), and a
real call went from 66% to 2% invented "Thank you." on the microphone. Not
measured: FP/min against a timed typing fixture, and end-of-speech latency.

## Capture and VAD

**4. The worklet already produces what any engine wants.** 320-sample mono
Float32 frames, 20 ms at 16 kHz (`pcm-tap.worklet.ts:1-37`, `frame-size.ts`),
from an `AudioContext` opened at `SEGMENT_SAMPLE_RATE` 16 kHz
(`capture-engine.ts:161`). No resampling anywhere in the renderer; the browser
does it inside the context. Segments reach the main process as 16-bit PCM.

**5. The RMS state machine is replaceable without a rewrite.**
`DEFAULT_VAD_CONFIG` (`packages/overlay-core/src/vad.ts:101-109`):
`frameDurationMs: 20`, `onsetRmsThreshold: 0.016`, `offsetRmsThreshold: 0.009`,
`onsetConfirmFrames: 2`, `silenceFramesToEndSegment: 28` (560 ms),
`preRollMs: 250`, `maxSegmentSeconds: 12`. So the handoff's 560 ms / 12 s is
right. `vadStep` is a pure reducer whose only per-frame input is
`computeRms(frame)` compared against two thresholds (`vad.ts:202-213`): feeding
it a Silero probability instead of an RMS value is a change of one input and
two constants, not a new state machine.

**6. One queue per engine run, not per channel.** `Run.queue` is a single array
with one `inFlight` request and `maxQueueDepth: 20`
(`transcription-service.ts:83-96,126-131`). Both channels share it, so two
segments that close together are transcribed one after the other, and the
second waits a whole decode. Sequence and duplicate tracking is per channel
(`seen`/`outstanding`), but the work is serial. This is a latency source no
engine change removes on its own.

**7. The timestamps are there; nothing compares them at runtime.** Each
`SubmittedSegment` carries `startedAt`, `closedAt`, `emittedAt`
(`shared/types`), and only the dev benchmark measures them
(`apps/desktop/scripts/bench-stt.ts`). The natural home for runtime
instrumentation is `settle()`/`pump()` in `transcription-service.ts`, next to
the new `transcription.ready` log record.

## Filters

**8. `verbose_json` is requested, but only `no_speech_prob` is parsed.**
`whisper-server-transcription.ts:28` asks for `verbose_json`;
`TranscriptionSegmentResult` keeps `text` and `noSpeechProb` only
(`packages/overlay-core/src/transcription-port.ts:7-10`). `avg_logprob` does
come back on this server (the bench script prints it), so a confidence rule
needs a port field, not a new request format. Whether `compression_ratio` is
present is unverified.

**9. Echo is flagged, never deleted, and never measured on real audio.**
Dice-coefficient similarity ≥ 0.85 inside a time window, with a minimum word
floor (`echo-filter.ts:15-26`, D23). No fixture in the repo covers a real
speakers-out call, so the me/them boundary is untested against bleed.

## The STT port

**10. A port exists, and it is segment-shaped only.** `TranscriptionPort` with
`transcribe(wavBytes, signal)` (`transcription-port.ts:18-21`), implemented by
`whisper-server-transcription.ts`, injected as `createPort`
(`transcription-service.ts`). A second engine implements this interface without
touching the service. A streaming (grey-layer) engine does not fit it: there is
no partial/final event shape anywhere yet.

**11. The child-process machinery is reusable as-is.** `startWhisperServer`
(`whisper-process.ts`) does free-port selection, spawn, readiness by polling
`/health` (200 vs 503), a stderr tail for diagnosis, SIGTERM then SIGKILL, and
an orphan record under `userData` with pid/start-time identity checks. There is
no restart policy: a child that dies after readiness moves the run to `error`.
A sherpa-onnx runner can reuse this shape exactly.

**12. Loading a native addon inside Electron is untested** — the spike's job.

## Sessions and the LLM

**13. The speech event's speaker is a closed two-value type.**
`type Speaker = "them" | "me"` (`session-context.ts:18`), used by the event, the
payload assembler (`payload.ts:72-103`) and the UI. `them:1` is therefore not a
free-form string: it changes a shared type, the persisted `events.jsonl` shape,
and everything that reads it.

**14. There is no trigger to replace: the app is reactive by decision.**
D1/N3 in `docs/execution-plan.md:52`: "Reactive, never proactive. … No answer
per conversational turn, no timed screenshots." Every Ask comes from a shortcut.
A `DecisionEngine` that fires every 1–2 s is not an implementation detail; it
reverses a recorded product decision and needs its own ADR first.

## Diarization, later

**15. "No audio stored" is behaviour, not a written policy.** No ADR states it.
Sessions persist `events.jsonl` and `session.json` only, and nothing writes
audio. Storing per-profile embedding vectors would need that policy written
down first, so there is something to amend.

**16. The UI knows exactly two speakers.** `speech-bubble.tsx:43-48` maps
`row.speaker` to a `me`/`them` label and a `data-speaker` attribute used by CSS.
Named or numbered speakers mean new labels, new colours, and an editing path.

## What this changes in the handoff's plan

- The grey/provisional layer needs a second port shape (partial/final events);
  the existing port cannot express it.
- Serial per-run transcription (§6) is an independent latency source; measure it
  in the spike, or a fast engine will still queue behind the other channel.
- `DecisionEngine` (§6 of the handoff) contradicts D1/N3 and is out of scope
  until that decision is revisited.
- Diarization touches a closed `Speaker` type, the event log and the UI, on top
  of the model work.

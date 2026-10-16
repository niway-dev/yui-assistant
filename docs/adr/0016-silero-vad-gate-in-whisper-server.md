# ADR 0016 — Silero VAD gate in whisper-server

- **Status:** accepted by the product owner (2026-09-22, "poner silero vad como
  filtro"); implemented on `feat/silero-vad-gate` (PR #59), not merged.
- **Date:** 2026-09-22
- **Status update (2026-10-16):** retired; superseded by ADR-0025. `whisper-server` and the
  Silero gate no longer exist in the code.
- **Retired 2026-09-28 by [ADR-0025](./0025-one-transcription-engine.md).** The
  gate is a whisper-server flag and cannot run without that process. Its
  _finding_ stands and is why [ADR-0023](./0023-per-token-confidence-filter.md)
  exists: an energy VAD is not enough, and a model's own non-speech probability
  was measured inert.

## Context

Whisper invents text for audio that holds no speech, most often "Thank you."
In the owner's 2026-09-22 meeting, 77 of 116 microphone segments (66%) were
that phrase. They came from typing and knocks on the desk (see
`docs/learning/2026-09-22-silero-vad-gate.md`). Two existing defences do not
stop it:

- The app's VAD (`packages/overlay-core/src/vad.ts`) measures only energy, so a
  keystroke opens a segment.
- The D25 hallucination filter (`transcript-filter.ts`) cannot catch it either.
  Its `no_speech_prob` check is inert on whisper-server v1.9.2, and a plain
  "Thank you." is deliberately not a junk phrase, because people say it.

whisper-server v1.9.2 already ships a neural speech detector (Silero), enabled
per server with `--vad --vad-model <file>`.

## Decision

- Start whisper-server with `--vad --vad-model <userData>/models/vad/ggml-silero-v5.1.2.bin`
  whenever that file exists. Every VAD threshold stays at upstream's default.
  A clip with no detected speech returns empty text, which the app already
  discards.
- Pin the model like a catalog entry: `SILERO_VAD_MODEL` in
  `apps/desktop/src/main/transcription/runtime-locator.ts` records the file, its
  size, SHA-256, repository `ggml-org/whisper-vad`, revision and licence (MIT).
  `scripts/setup-local-runtimes.sh` downloads it from that revision and refuses a
  checksum mismatch.
- Choose **v5.1.2**, not v6.2.0: in the measurement, v6.2.0 dropped a very
  quiet "Okay." that v5.1.2 kept. Both removed every synthetic noise clip.
- **Keep the model optional.** Without the file, whisper-server starts exactly
  as before. It is an 885 KB add-on to a 1.6 GB transcription model, not a new
  hard dependency.
- It is not bundled in the app. It lives next to the engine it serves, under
  `userData`, the same as the Whisper binary and weights (ADR-0012 Stage 1).
- **Keep the RMS VAD.** It still cuts the live stream into segments. Silero now
  decides whether a segment holds speech before Whisper decodes it.

## Alternatives rejected

- **Silero in the main process through `onnxruntime-node`.** It adds tens of MB
  of per-platform native binaries to the packaged app, for the same filtering
  effect. Reconsider if speaker diarization needs the same segments.
- **Silero in the renderer through ONNX Runtime Web / WASM.** It would replace
  the RMS segmenter outright, which is a larger rewrite of the capture path for
  no measured gain today.
- **Bundling the model in `resources/`.** Silero is useless without whisper-server,
  which is not bundled either. Shipping one without the other adds a file with
  no effect.
- **A duration cutoff or adding "Thank you." to the junk list.** Rejected in
  the 2026-09-21 baseline §5, because short real answers and a real "thank you"
  would be deleted.
- **Replacing Whisper with a non-autoregressive model** (Parakeet, via
  sherpa-onnx or Core ML). It is a larger change that stays open, and needs its
  own ADR and benchmark.

## Consequences

- Non-speech segments no longer reach decoding. In the synthetic measurement,
  such clips returned empty in ~0.53 s instead of inventing text in ~1.05 s.
- An existing install gets the gate only after re-running
  `scripts/setup-local-runtimes.sh`. The app gives no warning when the file is
  missing.
- The in-app Whisper model download (Settings → Transcription model) does not
  fetch the VAD model yet.
- A real quiet or clipped short answer may be judged non-speech. The synthetic
  clips never showed this with v5.1.2; real sessions are the check.

## Non-goals

- Tuning the VAD thresholds before a real session shows a problem.
- Speaker diarization, or any change to D6's "channel labelling, not
  diarisation".
- Changing D25's filter. It stays as a second line of defence.

## Reopen when

- A real session still shows invented "Thank you." lines on the microphone
  channel at more than a few percent of its segments.
- Real short answers ("ok", "yeah") go missing.
- Diarization or a replacement transcription model needs speech segments on
  the app side, which would favour running Silero in-process instead.

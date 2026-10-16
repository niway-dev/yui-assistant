# ADR 0023 — Parakeet's per-token confidence is the speech gate

- **Status:** accepted by the product owner (2026-09-26, "si armalo"); implemented
  on `feat/parakeet-log-prob-filter`.
- **Date:** 2026-09-26
- **Status update (2026-10-16):** current; the 2026-10-07 amendment matches the code.
- **Amended:** 2026-10-07 — the Whisper-only `no_speech_prob` branch that this
  gate sat beside is removed (see "Amendment" at the end).
- **Relates to:** ADR-0016 (Silero gate in whisper-server), ADR-0017 (two
  engines), ADR-0022 (the v3 checkpoint), ADR-0025 (one engine).

## Context

ADR-0016 exists because Whisper invents text for audio that holds no speech:
77 of 116 microphone segments in one real meeting were "Thank you.", triggered
by typing and knocks. Its fix was Silero, a neural speech detector that runs
_before_ the model, enabled with whisper-server's `--vad` flag.

That fix does not reach the Parakeet engine, and not because of an oversight:

- **The sherpa-onnx offline websocket server has no VAD option at all.** Its
  `--help` on the pinned v1.13.8 build lists none. The project ships Silero
  support only in separate file-in/file-out demo binaries
  (`sherpa-onnx-vad`, `sherpa-onnx-vad-with-offline-asr`), which are not
  servers.
- So Parakeet ran with two of the pipeline's three defences: the app's energy
  VAD (`overlay-core/vad.ts`, which a keystroke opens) and D25's text filter
  (`transcript-filter.ts`, whose `no_speech_prob` branch is measured inert).
- Parakeet invents less, not never. On the same eight clips with no gate, four
  produced something: "Okay." from 0.5 s of typing, "Okay." from a single
  knock, "Uh" from quiet noise. "Okay." from a keyboard is a word the reasoning
  model reads as agreement.

Parakeet reports `ys_log_probs`, a log probability per emitted token, and the
spike measured that its mean separates the two cases: everything invented at
-0.474 or below, every real utterance at -0.091 or above, across n=12. The
field arrived in every reply and `parseSherpaResult` never read it.

## Decision

The mean of `ys_log_probs` is the Parakeet path's speech gate. Segments whose
mean falls **below -0.3** are dropped before they reach the transcript.

1. `TranscriptionSegmentResult` carries `meanTokenLogProb`, beside
   `noSpeechProb` rather than merged into it. They are different measurements
   from different engines, and neither is an accuracy score.
2. **Absent is "no opinion", never zero.** Whisper reports no such signal;
   defaulting it to 0 would read as perfect confidence, and defaulting it low
   would delete every Whisper segment.
3. The mean covers **every** token, punctuation included, because that is how
   the -0.3 threshold was measured. Changing the statistic changes what the
   threshold means, so both move together or neither does.
4. A non-finite entry voids the whole mean rather than being skipped. One
   `-Infinity` would drag an average to nonsense and drop real speech on a
   parsing artefact.
5. **Every drop is logged** (`transcription.segmentDropped`, with the reason and
   the score but only the character count of the text). A threshold calibrated
   on twelve clips must be observable, and a transcript with a hole in it says
   nothing about why.
6. Whisper keeps Silero and its own routing. This gate is not a reason to
   remove it; it is the precondition that makes removing it discussable.

## Alternatives rejected

- **Spawn `sherpa-onnx-vad` per segment.** A process launch and two temporary
  WAVs for every segment, against a measured 141 ms decode. The gate would cost
  more than the transcription.
- **Build a second resident VAD sidecar.** Real work with no upstream server to
  start from, for a signal the engine already hands us for free. Worth
  revisiting if the log-prob gate proves insufficient — not before.
- **Lower the `no_speech_prob` threshold instead.** `transcript-filter.ts` warns
  against exactly this: whisper-server v1.9.2 reports ~1e-10 for silence and
  real speech alike, so no threshold separates them.
- **Excluding punctuation from the mean.** Defensible in the abstract — a
  period scores low on its own evidence — but it would invalidate the only
  measurements we have. Measure first, then change both.
- **Leaving the gate off by default, behind a setting.** The default is the
  decision. A signal with 3× headroom on both sides, logged on every drop, is
  better on than a setting nobody turns on after the meeting is already wrong.

## Consequences

- The Parakeet path gains a speech gate without a new process, a new model file,
  or a new download.
- **A miscalibrated threshold deletes real speech.** That is the risk this
  accepts, which is why every drop is logged and the threshold is one constant
  with a test asserting it stays inside the measured gap.
- The gate is dead weight for Whisper, whose segments arrive with the field
  absent and pass through untouched.
- `TranscriptionSegmentResult` gained a required field, so every construction
  site states its intent rather than inheriting a default.

## Non-goals

- Removing Whisper or Silero. Separate decision, ADR-0017's to reopen.
- Using the signal for anything but this gate — not accuracy, not a confidence
  shown to the user, not per-word scores.
- Per-word timing from `timestamps`/`durations`, which arrive in the same reply
  and stay unread.
- Calibrating the threshold on real sessions. That is the next block, and it
  needs recorded audio this decision does not create.

## Reopen when

Real sessions show the gate dropping speech the owner said, or letting invented
text through. Either way the evidence arrives through
`transcription.segmentDropped` plus the transcript, which is why that log exists
before the calibration does. If the threshold cannot be made to hold on real
audio, the rejected VAD-sidecar option is the fallback, not a lower threshold.

## Amendment (2026-10-07): the `no_speech_prob` branch is gone

Decision 1 above kept `meanTokenLogProb` _beside_ Whisper's `noSpeechProb`.
With Whisper removed (ADR-0025), no engine produced that field, and its filter
branch had been measured inert even when one did (baseline §4: ~1e-10 for
silence and speech alike). Carrying a permanently-`undefined` field and a
threshold that could never fire misled readers into thinking the pipeline had
two engine gates. So `noSpeechProb`, `noSpeechProbThreshold` and the
`no-speech-prob` drop reason were removed from `transcript-filter.ts`,
`transcription-port.ts` and the shared fixtures; the fixtures that exercised
the dead signal now exercise this ADR's signal at the spike's measured values.
Decision 2's "absent is no opinion" still holds for any future engine without
per-token confidence. A second engine signal returns only with its own
measurement showing it separates the two cases, not by reviving this one.

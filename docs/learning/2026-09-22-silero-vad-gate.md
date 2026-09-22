# Silero VAD gate in whisper-server — measurements

**Date:** 2026-09-22 · **Machine:** MacBook M5 Pro · **Runtime:** whisper-server
v1.9.2, `large-v3-turbo`, `-t 4`, `language=en`, `temperature=0`.
**Decision:** [ADR-0016](../adr/0016-silero-vad-gate-in-whisper-server.md).

## 1. The problem in a real session

The owner's stand-up meeting on 2026-09-22 (`sessions/2026-09-22T15-34-14-071Z-bf46fe04`,
418 speech events) gave this breakdown:

| Channel         | Segments | "Thank you." | Share   |
| --------------- | -------- | ------------ | ------- |
| `me` (mic)      | 116      | 77           | **66%** |
| `them` (system) | 302      | 3            | 1%      |

The owner traced the microphone's "Thank you." lines to their own typing and
knocks on the desk. Their duration ran from 280 ms to 11.4 s, so a length cutoff
cannot separate them from real speech. That confirms
[the baseline's §5](2026-09-21-transcription-quality-baseline.md#5-why-a--1-s-cutoff-was-rejected).
The app's RMS VAD (`packages/overlay-core/src/vad.ts`) opens a segment after
two 20 ms frames above RMS 0.016, and a keystroke clears that easily.

## 2. Method

Three throwaway `whisper-server` instances ran the same binary and model with
the app's own arguments: one without VAD, one with `--vad --vad-model
ggml-silero-v5.1.2.bin`, and one with `ggml-silero-v6.2.0.bin`. Every VAD
threshold stayed at upstream's default: threshold 0.50, min speech 250 ms,
min silence 100 ms, and 30 ms padding. Clips were fed through
`apps/desktop/scripts/bench/tx.py`.

The clips are synthetic, which is this measurement's main limit:

- Speech comes from macOS `say -v Daniel`, at 16 kHz mono PCM16.
- Keystrokes are 8 ms broadband bursts over a faint noise floor.
- Knocks are ~80 ms decaying 110 Hz thumps.
- Quiet speech is the `say` clip scaled to 12% and to 4% amplitude.

## 3. Results

| Clip                           | No VAD       | Silero v5.1.2 | Silero v6.2.0 |
| ------------------------------ | ------------ | ------------- | ------------- |
| 1 s digital silence            | "Thank you." | empty         | empty         |
| 0.8 s quiet noise              | "Thank you." | empty         | empty         |
| 0.6 s louder noise             | "."          | empty         | empty         |
| 0.5 s typing                   | "Thank you." | empty         | empty         |
| 2 s typing                     | "."          | empty         | empty         |
| 6 s typing                     | "."          | empty         | empty         |
| single knock                   | "Thank you." | empty         | empty         |
| three knocks                   | "Thank you." | empty         | empty         |
| "Yeah." / "Okay." / "Perfect." | correct      | correct       | correct       |
| "Sounds good." / "All right."  | correct      | correct       | correct       |
| "Thank you." (real)            | correct      | correct       | correct       |
| long sentence                  | correct      | correct       | correct       |
| 1 s typing, then "Okay."       | "Okay."      | "Okay."       | "Okay."       |
| long sentence over fast typing | correct      | correct       | correct       |
| "Yeah." at 12% amplitude       | "Yeah."      | "Yeah."       | "Yeah."       |
| "Okay." at 4% amplitude        | "Okay."      | "Okay."       | **empty**     |
| Wall time, non-speech clip     | ~1.05 s      | **~0.53 s**   | ~0.53 s       |
| Wall time, speech clip         | ~1.06 s      | ~1.06–1.44 s  | ~1.06–1.21 s  |

Findings:

1. **Every non-speech clip that invented text without VAD came back empty
   with either Silero model.** The app already discards empty results
   (`speech-from-transcription.ts` returns `null` when no segment keeps text).
2. **No real speech was lost with v5.1.2**, including a very quiet "Okay."
   v6.2.0 dropped that clip, which is why v5.1.2 is pinned.
3. **Non-speech clips got about twice as fast**, because the gate skips
   decoding. Speech clips cost roughly the same, within run-to-run noise.
4. The model file is 885,098 bytes; loading it adds nothing measurable to
   server start-up.

## 4. Real-session check

The owner ran the app from this branch after the model was installed, in a
4.8-minute call (`sessions/2026-09-22T17-13-33-959Z-84ff3dea`). They typed
and knocked on the desk on purpose while talking.

| Channel         | Segments | "Thank you." before (§1) | "Thank you." with the gate |
| --------------- | -------- | ------------------------ | -------------------------- |
| `me` (mic)      | 47       | 77 of 116 (66%)          | **1 of 47 (2%)**           |
| `them` (system) | 60       | 3 of 302 (1%)            | 0 of 60                    |

- Nearly every microphone line was real speech, in the owner's Latin American
  English.
- Short real answers survived: "It is.", "So yeah.", "Mm-hmm.", "A little bit.".
- The one remaining "Thank you." (1.96 s) may be real.
- What remains are a few one-word fragments ("in", "you", "of", "-"). They
  look like the RMS segmenter cutting sentences mid-way rather than invented
  text, and are a separate problem.

This session predates the `transcription.ready` log record, so the gate's state
is known from the branch, not from the log. From now on each engine start logs
`{"event":"transcription.ready","fields":{"model":…,"vad":true|false}}`.

## 5. What this does not prove

- Speech overlapped by a loud knock was not tested on its own.
- One real session is a small sample; watch the next few for lost short answers.
- The thresholds were not tuned; upstream defaults already passed every
  clip. Tune only if a real session shows lost short answers or leftover junk.

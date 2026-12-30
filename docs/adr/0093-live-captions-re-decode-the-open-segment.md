# ADR 0093 — Live captions re-decode the open segment

- **Status:** accepted (2026-12-30). Implemented on `feat/live-captions-core` and
  `feat/live-captions-ui`, off by default. On 2026-12-30 the built app ran on a Mac mini with
  replayed synthetic speech: the line appeared, grew and was replaced by the turn, and with the
  setting off none showed. Not verified in a real call, with a real microphone or in a screen share.
  On the engine alone (M5, synthetic speech) previews added nothing measurable to a final's wait
  at p95; it was not measured in the app.
- **Date:** 2026-12-30
- **Relates to:** [ADR 0025](0025-one-transcription-engine.md) (one engine, Parakeet through
  sherpa-onnx); [ADR 0036](0036-supervised-engine-inside-a-session-run.md) (the run and its engine
  generations); [ADR 0037](0037-lost-audio-is-a-transcript-gap.md) (what counts as lost audio);
  the [2026-09-04 roadmap](../specs/2026-09-04-provisional-live-captions-roadmap.md).
- **Applies to:** the desktop app's live transcription.

## Context

A segment is invisible until 560 ms of silence (or 12 s) closes it and it comes back decoded. While
a person keeps talking, the thread shows nothing. The engine is not what takes the time: on an
M5 Pro it decodes a segment in about 60–100 ms, several times faster than speech.

## Decision

1. While a segment is open, the audio it holds so far is decoded again, about every 600 ms, by the
   same local engine, and shown as a provisional line that the final replaces.
2. Segmentation does not change. The committed transcript is the same with captions on or off.
3. The setting is **off by default**: it costs processing while someone speaks.
4. Previews never enter the committed transcript, and a final never waits for one to finish,
   though a preview already decoding can slow it. They wait in their own slot, start only
   when no final or Ask is waiting, rest after each decode, and are dropped when stale. Their text
   is not stored, not logged, and not read by an Ask, a recap or the digest. A preview that fails
   records no gap; two in a row turn previews off for that engine generation.

## What is measured

From the [2026-09-22 spike](../learning/2026-09-22-streaming-stt-spike.md), section 6 (M5 Pro, the
owner's recording, the probe alone and not the app):

- Re-decoding every 600 ms: decode p50 102 ms, p95 271 ms; 13.0% of shown words revised; the last
  provisional text differed from the final by 14.2%.
- Cutting segments sooner instead: word error rate 12.72% at 560 ms of silence, 16.25% at 400 ms.

**Contention, engine alone** ([the bench](https://github.com/csdev19/invisible-assistant/pull/358), M5, synthetic Spanish and English speech,
2026-12-30): with both channels talking over each other, previews on minus off added **−13 ms** to a
final's wait at p95, under the 250 ms limit set for keeping these values. A negative number is not
"free": a final that did collide with a preview lost about 25 ms at p95 against one that did not, with the thread settings the app uses.
The probe models the scheduling; the app, real microphones and slower Macs were not measured.

## Alternatives rejected

1. **Cut segments after a shorter silence.** Rejected: it trades the accuracy of the saved
   transcript for speed, and still shows nothing while a person talks without pausing.
2. **A streaming-native engine.** Rejected: a second model with its own accuracy, download and
   supervision, for text that the final replaces anyway.
3. **A second engine process for previews.** Rejected: a second copy of the model in memory and a
   second child to supervise, to avoid a contention that measured small.

## Reopen when

- The added wait for a final, measured in the app or on a slower Mac, goes above 250 ms at p95.
- People find the revised words more distracting than the empty wait was.

# ADR 0037 — Audio that is captured but not transcribed becomes a gap event

- **Status:** accepted (2026-10-13; the owner chose durable events, open
  question 1). Implemented on `main` by #125, with the capture-side holes
  reported by #122's liveness work. The 2026-10-13 review follow-up
  (`fix/transcription-review-findings`) also writes a gap for an input that
  is still lost when capture stops, pauses or is rebuilt. Not yet verified
  live: the unplug and sleep/wake spans (spec §6).
- **Date:** 2026-10-13
- **Spec:** `docs/specs/2026-10-13-transcription-reliability.md` §4.4.
- **Relates to:** N7 (raw events are the durable truth), D23 (flagged echo is
  kept, not deleted), ADR-0023 (filter drops are logged).

## Context

The session log holds what was said (`speech`) and nothing about what was
missed. At `337c062` audio is lost without trace in several ways: queue
overflow, a failed or (once deadlines exist) timed-out decode, a run that
failed, an input that died, a context that stopped rendering during sleep.
The transcript then reads as continuous, so the person reviewing it, the
post-session digest and the model answering an Ask all read across the hole
as if nobody spoke. The only trace is a counter that no surface displays.

## Decision

1. **A new durable `SessionEvent` kind, `gap`**: `t` (audio-time start),
   `channel`, `durationMs`, and a closed-set `reason` (`queue-overflow`,
   `decode-failed`, `decode-timeout`, `engine-down`, `input-lost`,
   `context-stalled`, `session-closed`).
2. **Written by main**, from the dropped segment's own audio times, or from
   the capture owner's last-frame time to the first frame after recovery.
   Adjacent gaps on one channel within 2 s are coalesced.
3. **Not written for filter drops**: a segment the confidence gate or the
   junk filter removed was judged non-speech, and is already logged.
4. **Rendered everywhere the transcript is**: one muted Thread row, one line in
   the transcript markdown, one bracketed line in the model's bounded
   transcript. Live and stored rendering stay equivalent.

## Alternatives rejected

- **Counters in the health state only.** Gone when the session ends; the
  digest and later reading never learn of the hole.
- **An `afterGapMs` field on the next speech event.** A gap with no speech
  after it — the engine stayed down until the end — is never recorded.
- **Re-transcribing lost audio later.** Keeping raw audio for every session is
  a storage and privacy decision this app has not made.

## Consequences

- A new event kind touches the session store, the Thread view, transcript
  markdown, the digest input, the bounded transcript and the live/stored
  equivalence test. Readers must ignore unknown kinds so an older build can
  open a newer session.
- The model sees explicit holes; how an Ask, Explain or Recap words around
  them is `2026-10-13-answer-stream-reliability.md`'s decision.
- Gap totals become measurable per session, which is what tells whether the
  supervisor and liveness work (ADR-0036, spec §4.3) actually reduced loss.

## Non-goals

- Storing the lost audio itself.
- Gaps for audio the person chose not to capture (Pause, a channel turned off).
- Showing gap totals as a session score.

## Reopen when

- Gaps prove so frequent that the Thread becomes noise, which would argue for
  a coarser coalescing rule rather than for dropping the record.
- Raw audio retention is decided, making re-transcription possible.

# ADR 0081 — Call audio: two Opus tracks, opt-in, local

- **Status:** accepted (2026-10-24, owner spec). Implementation on branch
  `feat/desktop-call-audio-replay`; not verified live. Amended by
  [ADR 0083](0083-a-call-continues-in-parts-inside-one-session.md) (2026-10-24), and by the
  second amendment below (where the opt-in is asked, 2026-10-24).
- **Date:** 2026-10-24
- **Relates to:** [spec](../specs/2026-10-24-call-audio-replay-and-recaps.md) (decisions D1–D5 and
  the shape of D7), [plan](../plans/2026-10-24-call-audio-replay.md),
  [ADR 0066](0066-visible-in-screen-share-is-a-product-mode.md) (Hidden mode hides pixels, it does
  not change what is saved), [ADR 0080](0080-capture-hidden-the-cursor-is-not-yuis-to-change.md)
  (the recording indicator says its state with pixels, never with the cursor).

## Context

Yui transcribes both sides of a call and discards the audio. A person who doubts a line of the
transcript has nothing to check it against. The owner wants to listen to the call again, next to
the transcript, with each line landing on the exact second it was said.

Audio raises three concerns the transcript does not. It is far larger than text (about 29 MB per
hour at 32 kbps for two tracks). It is more sensitive: recording other people can require telling
them, depending on jurisdiction. And it must not change what the models see, because the answer,
recap and summary pipelines are built on the transcript.

The repository has no database: a call is a session folder (`sessions/<id>/`) holding
`events.jsonl`. Capture already produces two separate 16 kHz mono PCM streams (microphone and system
audio) on one `AudioContext` clock, and every speech event already knows its channel.

## Decision

**Yui can save a call's audio as two mono Opus tracks in one Matroska file, only when the person
turns it on, only on this Mac.**

1. **Two tracks, never a mix.** Track 0 is me (microphone), track 1 is them (system audio). Each
   transcript segment already knows its channel; a mix would destroy that and make mute and solo
   impossible. A mixed file is only ever derived, on export.
2. **One file per part.** `sessions/<id>/audio/part-1/audio.mka`: Matroska, Opus mono, both
   tracks in one container with a common write clock. Next to it `peaks.bin` (50 Int8 peaks per
   second per track, interleaved) so the waveform draws without decoding, and
   `sessions/<id>/audio/manifest.json` for status, tracks, gaps and sizes. Everything lives inside
   the existing session folder, so deleting a call deletes its audio.
3. **Opt-in with a visible indicator.** "Save call audio" is Off by default. Turning it on for
   the first time shows a consent sheet (what is saved, where, how long, and that telling
   participants is the person's responsibility). A profile may override it with "Use default /
   Always / Never"; Never wins. While recording, the rail shows a red dot and "Saving audio",
   also in Hidden mode. Listening (transcribing) and recording (saving audio) stay separate in the
   interface.
4. **Local only.** Audio is never uploaded: not to Yui Cloud, not to a bring-your-own-key
   provider. Only text travels to a remote engine, as today. Exporting audio is a person's action
   that writes a file where they choose.
5. **Audio is evidence, never model input.** The transcript stays the source for answers, recaps
   and summaries. Audio is forked from the capture frames and written; it does not enter any
   prompt.
6. **Retention is separate from transcripts.** "Keep call audio for: 30 days / 90 days / Until I
   delete it", default 30 days. A job at launch and every 24 h deletes the audio of calls past the
   period and leaves transcript and summary untouched. "Delete audio" in the replay does the same
   by hand.
7. **Encoding.** Opus, mono, `application: voip`, 32 kbps by default (24 / 32 / 48 allowed), 20 ms
   frames. The recorder encodes the 16 kHz input as it arrives and resamples to 48 kHz only if
   the encoder refuses 16 kHz.
8. **One clock.** Audio frames are stamped on the clock that already stamps speech onsets,
   minus the session's `startedAt`, so a click on a segment lands on the audio with no later
   correction. A hole larger than 40 ms is filled with silence; a pause is a recorded gap.

## Alternatives rejected

1. **A single mixed track.** Smaller and simpler to play. Rejected: it throws away which
   channel each segment came from, so there is no mute or solo, and the replay could not show
   who was speaking where the transcript was wrong.
2. **Two separate files.** Easy to write. Rejected: two write clocks to keep aligned, two files
   to move, delete and recover, and no gain over a container built for several named tracks.
3. **Screen or video capture.** Would add context. Rejected: video multiplies the size by about
   15 and adds nothing to the case that matters, checking what was said against the transcript.
4. **Uploading recordings to Yui Cloud.** Would enable sync and server-side processing. Rejected:
   it turns a local assistant into a recording service, with the consent and retention burden that
   brings. Reopening needs its own ADR.
5. **Storing audio in a database.** Rejected: the repository has no database, and audio belongs
   beside the session's other files so a call stays one unit to inspect and delete.

## Consequences

- With the switch off, nothing on disk changes and History shows "Audio wasn't saved for this
  call".
- Disk use grows by about 29 MB per hour of saved call at the default bitrate, bounded by the
  30-day default retention.
- The recorder is a second consumer of the capture frames. It runs on its own queue and, if it
  falls more than 5 s behind, drops its own audio and records a `dropout` gap. It never slows the
  transcriber.
- A process crash mid-call should leave a playable file up to the last cluster; this has not been
  tested with a killed process.
- Not verified live: real `AudioEncoder` output, playback on a recorded call, track alignment
  within 40 ms (the reference-tone test is deferred), and the viewer's side of a screen share
  while the indicator is on.
- A transcript correction lives in `review.json`; `events.jsonl` is never rewritten.

## Non-goals

- Recaps, resuming a call in parts (Continue), and pitch-preserving time-stretch for 1.5× and 2×.
  They are phases 2–4 of the spec and need their own decisions; phase 1 changes pitch at higher
  speeds.
- Screen recording, speaker diarization, uploading audio, and an "exclude from backups" setting.
- Any use of audio by the models.

## Reopen when

- Yui Cloud offers a feature that needs audio server-side and the owner decides to ship it
  (which would need consent and retention rules of its own), or
- the capture pipeline stops producing two separate streams (a platform where only a mix is
  available), or
- the renderer's WebCodecs Opus encoder proves unreliable in the pinned Electron and the fallback
  to a native encoder changes the container choice.

## Amendment (2026-10-24)

[ADR 0083](0083-a-call-continues-in-parts-inside-one-session.md) lets a call continue in parts.
A continued call records its next part into `audio/part-<n+1>/`, and that part's frames are
stamped from the part's own start, not the session's `startedAt` (decision 8 still holds inside
each part). `callAudioAvailable` is true for any manifest that is not deleted and has a finished
part, so earlier parts stay playable while the next one records. Built on branch
`feat/desktop-call-replay-phase4`; not verified live.

## Amendment (2026-10-24): where the opt-in is asked

Decision 3 stands: saving call audio is opt-in, `saveCallAudio` is `false` on disk by default,
and nothing is recorded until the person says yes with the facts in front of them. What moved is
where the question is asked. Instead of waiting behind the Settings switch, it is put to the person
once, preselected on, by whichever surface comes first:

- the setup wizard's new stage "Save call audio" (stage 3 of 4), and
- for people who finished setup before that stage existed, a one-time "New: save call audio" sheet
  over Home (not shown to someone who already consented in Settings).

Both reuse the consent sheet's facts and responsibility line from one component, so the four
surfaces (wizard, Home sheet, Settings sheet, the rail's first-save note) cannot drift. A yes sets
`saveCallAudio` and `callAudioConsentAcknowledged`; any answer sets the new
`callAudioPromptSeen`. The rail adds a one-time note on the first call that saves audio
(`callAudioFirstStartNoteSeen`). Red is reserved for "audio is being kept right now"
(`--status-recording`). Built on branch `feat/desktop-call-replay-phase5-save-audio-onboarding`;
not verified live.

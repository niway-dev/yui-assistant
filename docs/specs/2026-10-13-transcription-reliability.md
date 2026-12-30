# Transcription reliability: transcription must never fail silently

- **Status:** accepted and implemented on `main` (2026-10-13), one PR per
  item of §7, merged as a stack: #107 (observability and safe fixes), #110
  (no lost or duplicated words), #115 (health, ADR-0035), #118 (supervised
  engine, ADR-0036), #122 (input liveness), #124 (source picker, from the
  owner answers), #125 (gap events, ADR-0037), #126 (Stop drain and
  `gemini-live` gated), #127 (echo ordering and turn boundaries), #128
  (confidence-gate measurement harness). A code review of the merged stack was
  fixed in `fix/transcription-review-findings`. **Not verified live:** none of
  §6's manual checklist has been run — in particular AirPods and the system
  default changing mid-call, Chromium reporting the `default` alias as the
  microphone's device id, sleep/wake recovery, engine kill and the packaged
  build. The design below was written against `origin/main` at `337c062`;
  every file:line refers to that commit, not to the code as implemented.
- **Date:** 2026-10-13
- **Sibling specs:** `2026-10-13-answer-stream-reliability.md` owns what an Ask
  does with an incomplete transcript; this spec only defines what it is told.
- **ADRs created (accepted):** [0035](../adr/0035-transcription-health-is-always-visible.md),
  [0036](../adr/0036-supervised-engine-inside-a-session-run.md),
  [0037](../adr/0037-lost-audio-is-a-transcript-gap.md).

## Summary

Today the app can stop transcribing in the middle of a call and keep showing
"Listening". An engine crash, three failed segments, a missing model, a wedged
decode, an unplugged microphone or a laptop that slept all end the same way:
the widget does not change, the only error (if any) sits in the Thread tab's
status line, and the next Ask answers from a transcript that stopped minutes
ago while reporting it as complete.

This spec makes four changes of principle and a set of small repairs:

1. **One health state, owned by main, always visible.** "Listening" means the
   engine is live _and_ audio frames are arriving. Anything else has its own
   state, label and action in the widget (ADR-0035).
2. **The engine child is supervised inside the session's run.** A crash or a
   wedged decode restarts the child, keeps the run id, the queue and the
   capture binding, and gives up loudly after a bounded number of restarts
   (ADR-0036). Every decode gets a deadline.
3. **Capture detects a dead input.** Track `ended`, device changes, audio
   context state, sleep/wake and a frame-arrival watchdog; the open segment is
   flushed and the input re-acquired.
4. **Lost audio is written down.** A dropped, timed-out or never-captured span
   becomes a `gap` event in the transcript, so the Thread, the digest and the
   model all see the hole instead of reading across it (ADR-0037).

The repairs: VAD flush duplicates ~240 ms of audio, Pause discards the open
segment, the readiness probe spins, a spawn error crashes main, a full-size
`.partial` blocks the download for ever, pre-ADR-0025 sessions read as
corrupt, the echo filter misses echoes processed out of order, and the
confidence gate is unmeasured on Spanish and call audio.

## Decisions

| #   | Decision                                                                                                                                                                                                                             | Why                                                                                                                                                       | ADR                                                         |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------- |
| D1  | Main derives one `TranscriptionHealth` (`starting · live · degraded · recovering · down · paused · stopped`) from engine state + capture reports; widget, Thread and Ask all read it.                                                | Two surfaces (widget, Thread) already disagree; the renderer cannot see engine internals and main cannot see frames unless capture reports them.          | **creates 0035**                                            |
| D2  | The widget never says "Listening" unless health is `live`; `down` outranks every other widget status.                                                                                                                                | "Listening" over a dead engine is the failure this spec exists for.                                                                                       | 0035                                                        |
| D3  | The engine child is a replaceable _generation_ inside a run: crash or wedge → restart with backoff, up to 3 restarts in 5 minutes, then `down` with a Retry action.                                                                  | Keeps the run id, sequences, settle barrier and capture binding intact; recovers the common transient crash without a person noticing more than a banner. | **creates 0036**                                            |
| D4  | Every decode has a deadline (`4 s + 0.5 × audio seconds`, cap 10 s); a timed-out decode counts as a failure and two in a row restart the child.                                                                                      | A wedged decode currently freezes the pump for ever with no error.                                                                                        | 0036                                                        |
| D5  | A leftover engine child is reaped on the next start using a record file with process identity, as the 2026-09-04 pipeline spec §4 already designed for Whisper.                                                                      | `cleanupOrphans` returns `"none"`; a crash leaves ~1.2 GB resident.                                                                                       | none (reuses pipeline spec §4)                              |
| D6  | Capture listens to track `ended`/`mute`, `devicechange`, `AudioContext` `statechange`, main's `powerMonitor` `resume`, and runs a 2 s frame-arrival watchdog; a lost input flushes its open segment and is re-acquired with backoff. | Events alone are not reliable across devices and sleep; the watchdog is the backstop that makes "audio is flowing" a measured fact.                       | none                                                        |
| D7  | Audio that is lost (overflow, failed or timed-out decode, engine down, input lost) is appended as a durable `gap` event and rendered to the model as one line.                                                                       | A hole the transcript does not mention reads as "nobody spoke".                                                                                           | **creates 0037**                                            |
| D8  | `prepare()` returns the health snapshot with the barrier result; the Ask decides what to do with it.                                                                                                                                 | `pending: 0` on a dead run is reported as "complete by definition" today.                                                                                 | none; consumed by `2026-10-13-answer-stream-reliability.md` |
| D9  | A VAD flush removes emitted frames from the pre-roll ring and keeps the channel in `speech` with an empty segment.                                                                                                                   | Fixes the reproduced 12-frame overlap without a new segmentation rule; reuses the max-length cut's empty-remainder path.                                  | none                                                        |
| D10 | Pause flushes and submits the open segment; Stop flushes, then main drains for at most 3 s before invalidating the run.                                                                                                              | Up to 12 s of the last thing said is discarded today.                                                                                                     | none (owner question Q3 on the drain)                       |
| D11 | The confidence gate's threshold does not move until a Spanish / Spanglish / call-audio measurement exists; every segment's score is logged, kept or dropped.                                                                         | ADR-0023 asked for exactly this before tuning; today only drops are logged.                                                                               | reuses 0023 (amendment when measured)                       |
| D12 | Echo detection tolerates a small negative time delta and the pump transcribes an overlapping system segment before a mic segment.                                                                                                    | A mic echo transcribed before its system turn is never compared against it.                                                                               | reuses D23 (no ADR)                                         |
| D13 | Small repairs: readiness backoff, spawn `error` listener, full-size `.partial`, staged-bytes count, retired-mode sessions, engine-neutral messages, `gemini-live` gated, `mergeTurns`.                                               | Each is a local bug with one obvious fix.                                                                                                                 | none                                                        |

## Open questions for the owner

1. **Gap events in the durable log (ADR-0037).** They change the stored
   session format (a new `SessionEvent` kind) and what the model reads. The
   alternative is a status-only counter that disappears when the session
   ends. Recommendation: durable events.
2. **AirPods and the default microphone.** When AirPods connect and become
   the system default mid-call, should capture follow the system default
   (re-acquire, show "Microphone switched to AirPods") or stay on the device
   it started with and only warn? Recommendation: follow the default, because
   the call app the owner uses usually does too, and a mic that keeps hearing
   the laptop while the owner talks into AirPods produces quiet, low-confidence
   audio the gate then drops.
3. **Stop drains up to 3 s.** Closing a session would wait (bounded) for the
   last segment to transcribe, showing "Saving the last words…". The
   alternative is today's behaviour plus the existing Stop warning.
   Recommendation: drain; 3 s against a measured median decode of 84–230 ms.
4. **`gemini-live`.** Disable it in Settings as Home already does (and refuse
   to start a session with it), or remove it from `TRANSCRIPTION_MODES`
   entirely, which amends D14 and ADR-0017? Recommendation: disable now,
   remove when a cloud transcription design exists or is dropped.
5. **Calibration corpus.** Is the owner willing to record ~40 short clips
   (Spanish, Spanglish, a call through speakers, a call through headphones)
   with a checked transcript? And may a debug-only setting keep the WAV of a
   dropped segment on disk (never uploaded) so drops can be listened to?
6. **Restart limits.** 3 restarts in 5 minutes with 1 s / 5 s / 15 s backoff
   are starting points, not measurements. Acceptable?

### Owner answers (2026-10-13)

These settle the open questions above; where they differ from a proposal in the
detail sections, the answer wins.

- **Device changes mid-call:** capture **stays on the device the owner selected**;
  it does not follow the system default. It warns when that device disappears.
  New item: a source picker in the session toolbar to switch the microphone and
  the screen/system-audio source during a session.
- **Stop:** waits up to 3 s to transcribe the last words (D10, accepted).
- **`gemini-live`:** disabled in Settings, and a session refuses to start with it.
- **Calibration audio:** use public Hugging Face speech datasets with permissive
  licences (for example Common Voice Spanish, FLEURS `es_419`, Multilingual
  LibriSpeech Spanish) to measure Spanish accuracy and the -0.3 confidence gate.
  They cannot reproduce call compression, speakers-versus-headphones echo or the
  owner's microphone, so a small owner-recorded set stays a later, optional step.
- Gap events durable (ADR-0037) and the restart limits: take the recommendations.

## Out of scope

- The confidential-profile feature (owner decision).
- What an Ask, Explain or Recap shows or does with an incomplete or stale
  transcript, and the answer stream's own failures:
  `2026-10-13-answer-stream-reliability.md`.
- Replacing the energy VAD with a neural one, or adding a second sidecar
  (ADR-0023's rejected alternatives stand).
- Implementing cloud transcription (`gemini-live`).
- Live partial captions (`2026-09-04-provisional-live-captions-roadmap.md`).
- Windows and Linux capture specifics beyond keeping the code platform-neutral.
- Speaker diarization.

---

## 1. The pipeline as it is

Confirmed in code at `337c062`.

| Stage            | Where                                                                                                                    | What it does                                                                                                                                                    |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Acquire          | `renderer/src/features/capture/mic-capture.ts:11`, `system-audio-capture.ts:76`                                          | `getUserMedia({audio:true})` for the mic (default device); ScreenCaptureKit loopback via `chromeMediaSource: "desktop"` for system audio (ADR-0011).            |
| Frame            | `capture/pcm-tap.worklet.ts:60-64`, `capture-engine.ts:163-177`                                                          | An `AudioWorklet` turns 128-sample quanta into 320-sample (20 ms at 16 kHz) mono frames stamped with the context clock.                                         |
| Segment          | `packages/overlay-core/src/vad.ts:179-367`, `capture-engine.ts:374-390`                                                  | One energy VAD per channel: onset 0.016 RMS ×2 frames, 250 ms pre-roll, 560 ms silence ends, 12 s max-length cut at the quietest frame.                         |
| Submit           | `capture-engine.ts:292-337`                                                                                              | PCM16 + sequence + audio-clock timestamps over IPC to main, tagged with `sessionId` and `engineRunId`.                                                          |
| Session owner    | `renderer/src/features/widget-surface/use-session-capture.ts:67-143`                                                     | Starts capture when a session exists, with the run id read once at start; Pause = `captureEngine.stop()`; Stop = stop capture then close.                       |
| Validate + queue | `main/transcription/transcription-service.ts:318-362`                                                                    | Validates, de-duplicates, queues (max 20, drops oldest on overflow).                                                                                            |
| Engine lifecycle | `transcription-service.ts:168-276`, `engines.ts:44-84`, `sherpa-process.ts:161-212`                                      | One run per session; spawns `sherpa-onnx-offline-websocket-server`; readiness = a decoded 100 ms of silence; exit after readiness → `fail()`.                   |
| Decode           | `transcription-service.ts:468-542`, `sherpa-transcription.ts:102-139`                                                    | One segment at a time, one WebSocket per segment; 3 consecutive failures → `fail()`.                                                                            |
| Filter + label   | `overlay-core/src/speech-from-transcription.ts:49-91`, `transcript-filter.ts:118-137`, `echo-filter.ts:81-109`           | Drops mean token log-prob < -0.3, bracketed tags, junk phrases; labels mic = `me`, system = `them`; flags a mic turn ≥ 0.85 Dice against a `them` turn in 15 s. |
| Append           | `transcription-service.ts:522-527`                                                                                       | Appends a durable `speech` event and broadcasts it.                                                                                                             |
| Status           | `transcription-service.ts:144-157`, `renderer/.../thread/engine-status-line.tsx:22-50`, `widget/session-status.ts:28-40` | Engine state broadcast; shown as one line in the Thread tab only (`panel/thread-tab.tsx:96`); the widget derives its status from Ask state and queue size only. |
| Ask barrier      | `main/ipc/context-preparation.ts:28-60`, `transcription-service.ts:377-418`                                              | Flush open audio through the cutoff, wait (bounded) for those sequences to settle, report what is still pending.                                                |
| Model context    | `overlay-core/src/bounded-transcript.ts:67-87`                                                                           | Merges consecutive same-speaker events into turns for the prompt.                                                                                               |
| Weights          | `main/transcription/model-download.ts:87-183`, `parakeet-download.ts:56-95`, `main/ipc/transcription-model.ipc.ts`       | Resumable `.partial`, SHA-256, staging directory renamed into place.                                                                                            |

Found sound and kept as is: VAD chunk accounting at the max-length cut,
AudioContext-clock timestamps, the wire format, the settle barrier,
stop/in-flight revalidation, the download checksum and staging, the
permissions flow, `migrateTranscriptionMode` itself.

## 2. Current behaviour, per problem

Each item re-verified in code. **Confirmed** means read in code (and, where
noted, reproduced); **plausible** means inferred from platform behaviour and
not yet observed on this machine.

### P1. Ask answers on a dead transcript, with no recovery — confirmed

- `fail()` (`transcription-service.ts:260-276`) sets `status: "error"`,
  invalidates the run and stops the child. It is reached from a child exit
  after readiness (`:241-245`), three consecutive segment failures
  (`:533-535`), a missing runtime or model (`:212-217`), and any throw in
  `prepare`, including `transcriptionEngineFor("gemini-live")`
  (`engines.ts:91-94`, caught at `:255-256`).
- After it, `currentRunId()` is `null` (`:159-161`), so `prepare` returns
  `{ pending: 0, reason: null }` (`context-preparation.ts:31-34`): the Ask
  proceeds as if the transcript were complete.
- The widget's status ignores engine state entirely
  (`widget/session-status.ts:28-40`; inputs are Ask status, queue size and
  pause), so it keeps "Listening". The error text appears only in
  `EngineStatusLine`, mounted in the Thread tab (`panel/thread-tab.tsx:96`).
- Nothing restarts a run. The renderer keeps submitting with the retired run
  id (`use-session-capture.ts:85-91` captured it once); each submission is
  refused at `transcription-service.ts:325-327` and silently increments
  `droppedCount`.
- A model downloaded _during_ a session never helps that session: nothing
  re-runs `prepare`.

### P2. Segment failures and drops are invisible — confirmed

- A failed decode sets `detail` (`:532`); an overflow sets it too (`:357`).
  `EngineStatusLine` renders `detail` only when `status === "error"`
  (`engine-status-line.tsx:35-36`), so neither is ever seen while the engine
  is `ready`.
- `droppedCount` is broadcast but no renderer code reads it (only
  `use-transcription-state.ts:17`'s default and test fakes).
- Neither `pump`'s catch (`:528-536`) nor `fail()` writes a log record. The
  only transcription records are `transcription.ready` and
  `transcription.segmentDropped`.
- `detail` is cleared only for the "falling behind" prefix when the queue
  drains (`:475-478`); a "Transcription failed: …" detail survives a
  successful recovery until the next `start()`.
- Extra finding: the renderer reports `captureErrors` in every
  `reportCaptureState` (`capture-engine.ts:272-277`), and main discards them
  (`transcription-service.ts:364-368` reads only `speakingChannels`).

### P3. A dead or ended input is never detected — confirmed (absence), mechanism partly plausible

- No `ended`, `mute`, `devicechange` or `statechange` handler exists anywhere
  under `renderer/src/features/capture/` (searched).
- The worklet posts frames only when `inputs[0]` has channels
  (`pcm-tap.worklet.ts:62`, and `createFrameAccumulator` returns on an empty
  input at `:23`).
- Refinement of the audit: _plausibly_, an ended track behind a
  `MediaStreamAudioSourceNode` delivers silent frames rather than no input,
  in which case an open segment closes normally after 560 ms of silence and
  the channel then just stays silent. The case that **does** leave a segment
  open is when `process()` stops being called at all — the context suspended
  or interrupted (sleep, output-device loss). Both end in silence with no
  error; which one happens per device is a live-test item (§8).
- `getUserMedia({audio:true})` binds the default device at acquisition. When
  AirPods connect and become the default, capture plausibly keeps reading the
  built-in mic; when they disconnect while in use, the track plausibly ends.
  MDN documents `ended` for "hardware … removed or ejected"
  ([MDN](https://developer.mozilla.org/en-US/docs/Web/API/MediaStreamTrack/ended_event)).

### P4. Ask flush duplicates ~240 ms of audio — confirmed, reproduced

`vadFlush` (`vad.ts:337-367`) closes the whole open segment and, when nothing
is left after the cutoff, returns to `idle` **keeping `state.ring`**
(`:352-356`). Speech that continues re-confirms onset within two frames, and
the new segment takes the whole ring as pre-roll — frames that were already
emitted. Reproduced at `337c062` with 20 silent frames, 50 loud frames, a
flush at the last frame and more speech: the flush emitted frames 9–69 and
the next segment started at frame 58, an overlap of 12 frames (240 ms). The
last word before the Ask is plausibly transcribed twice, and the two
segments' sample timestamps overlap.

### P5. The confidence gate is calibrated on twelve English clips — confirmed

- Threshold -0.3 (`transcript-filter.ts:67-70`), from n=12 English clips
  (ADR-0023). Spanish, Spanglish and system-channel (call codec) audio are
  unmeasured. ADR-0022's FLEURS Spanish run measured WER, not the gate.
- Drops are logged with reason, character count and score
  (`transcription-service.ts:513-519`); kept segments' scores are not, so the
  margin of real speech above -0.3 cannot be read from a log.
- `DEFAULT_JUNK_PHRASES` (`transcript-filter.ts:55-65`) is English
  Whisper-era YouTube phrases. The hub's own checklist warns against relying
  on such a list ([local-speech-to-text](https://github.com/csdev19/general-knowledge/blob/main/desktop/local-speech-to-text.md#checklist)),
  so the fix is not a Spanish list.

### P6. No per-segment deadline — confirmed

`createSherpaTranscription().transcribe` (`sherpa-transcription.ts:104-138`)
resolves on a message and rejects on close, error or abort. Nothing aborts it
on time. `pump` awaits it (`transcription-service.ts:485-488`) with
`run.inFlight` set, so a server that accepts the connection and never
answers freezes the pump. New segments queue to 20 and then drop oldest
(`:350-358`), with `status` still `ready`.

### P7. An orphaned engine child survives a crash — confirmed

`cleanupOrphans: async () => "none"` (`engines.ts:81-83`); the sidecar writes
no record (`sherpa-process.ts:26-27`). The coordinated quit
(`main/index.ts:877-897`) covers a normal exit only. After a main-process
crash or SIGKILL, the ~1.2 GB child keeps running and nothing reaps it next
launch. The 2026-09-04 pipeline spec §4 designed identity-checked orphan
cleanup for whisper-server; it was not carried to sherpa.

Packaged build note — **plausible, unverified**: the hardened runtime
(`electron-builder.yml:70`) strips `DYLD_*` variables for a hardened child
without `com.apple.security.cs.allow-dyld-environment-variables`, which the
entitlements do not grant (`build/entitlements.mac.plist`). The bundled
layout resolves `libonnxruntime.dylib` through `@loader_path/../lib`
(`scripts/stage-engines.sh:7`), so `DYLD_LIBRARY_PATH`
(`sherpa-process.ts:172`) is probably not needed there. No signed build has
run (ADR-0024 status), so this belongs on the live checklist.

### P8. Pause and Stop discard the open segment — confirmed

`captureEngine.stop()` (`capture-engine.ts:714-741`) tears the rigs down
without calling `rig.vad.flush`. Pause and Stop both call it
(`use-session-capture.ts:121-143`). Up to 12 s (`maxSegmentSeconds`) of the
last thing said is lost. Stop then closes the session, and `onClosing` calls
`transcriptionService.stop()` (`main/index.ts:774-778`), which discards the
queue (`transcription-service.ts:286-300`) — so even a flushed segment would
be dropped by the close.

### P9. Pre-ADR-0025 sessions read as corrupt — confirmed

`isSessionSettings` requires `isTranscriptionMode` (`shared/types/session.ts:50`),
which rejects the retired `local-whisper`. `readStoredSessionSettings`
returns `null` for such a session (`main/session/session-manager.ts:321`) and
the digest resolver then falls back to the global reasoning mode
(`:296-300`), not the one the session recorded. `getCurrentSession()` does
the same for the live session (`:420`).

### P10. Readiness probe busy loop; spawn error crashes main — confirmed

`startSherpaServer`'s loop (`sherpa-process.ts:190-209`) calls `probe` with
no delay; a refused connection fails immediately, so the loop spins until the
server listens (the audit counted 61 attempts in 19 ms). There is no
`child.on("error")`; a spawn failure (`ENOENT`, `EACCES`) emits `error` on a
`ChildProcess` with no listener, which Node throws as an uncaught exception
in main. `locate` checks the file exists first (`engines.ts:50-60`), so this
needs a race or a permissions problem — rare, but fatal when it happens.

### P11. The echo filter is fragile — confirmed (code), effect plausible

- `detectEcho` skips any `them` turn later than the mic turn
  (`echo-filter.ts:93-94`). A mic segment that opens a little before the
  system segment (room noise in the pre-roll, a max-length continuation)
  is never compared.
- The two channels are segmented independently, so one sentence can be one
  system segment and two mic segments; each mic half scores below 0.85 Dice
  against the whole.
- One FIFO queue (`transcription-service.ts:349, 470`): when the mic copy
  closes first, it is transcribed while `recentThem` does not yet hold the
  system turn (`:499-526`), and it is never re-checked.

### P12. Download resume can fail for ever — confirmed

A `.partial` that already holds every byte (the app quit between the last
write and the rename, or during hashing) sends `Range: bytes=<size>-`
(`model-download.ts:115-121`); the server answers `416`, which is not `ok`,
so the outcome is `failed` and the partial is kept (`:132-136`). Every retry
repeats it. Separately, `parakeetStagedBytes` (`parakeet-download.ts:35-42`)
counts only verified files although its comment says it includes the
in-progress `.partial`, so the disk check overstates the space still needed.

### P13. Small items — confirmed

- The user-facing exit message says `whisper-server exited unexpectedly`
  (`transcription-service.ts:243`); `transcription.ready` logs `vad` and
  comments cite Silero/ADR-0016 (`:246-252`) for an engine that has neither.
- `gemini-live` is selectable in Settings (`settings-page.tsx:331-342`,
  deliberately, per its comment at `:316-320`) and disabled on Home
  (`home-page.tsx:494-496`). A session that inherits it fails in `prepare` and,
  per P1, looks like it is listening.
- `mergeTurns` (`bounded-transcript.ts:67-87`) merges same-speaker events
  across any gap and sets `endMs` to the last event's **start**, which the
  checkpoint filter (`:105`) and window filter (`:110`) then compare against.
- `speakingChannels` can stick: `captureEngine.stop()` clears its own copy
  (`capture-engine.ts:737`) but never reports it to main, so after Pause the
  Thread line keeps "speech in progress"; `fail()` does not clear it either.

## 3. Target behaviour

1. At every moment of a session the widget states one of: live, recovering,
   degraded (with what was lost), down (with what to do), paused. No state
   claims "Listening" without the engine live and frames arriving.
2. A crashed or wedged engine comes back without the person doing anything,
   within ~10 s, and audio captured meanwhile is transcribed when it returns,
   unless it overflowed — in which case the hole is recorded.
3. An input that dies is noticed within ~2 s, its open speech is kept, and
   capture reconnects to the right device on its own.
4. Every span of audio the app captured but did not transcribe is in the
   transcript as a gap, with its reason, and in the log.
5. An Ask knows whether the transcript it reads is live, recovering or
   stopped, and since when.
6. No word is sent to the model twice because of an Ask, and nothing said
   just before Pause or Stop is thrown away.

## 4. Design per item

### 4.1 Transcription health (P1, P2, P13) — ADR-0035

**Model.** Main computes `TranscriptionHealth` on every engine or capture
change and broadcasts it inside `TranscriptionEngineState`:

```ts
type TranscriptionHealthState =
  | "starting"
  | "live"
  | "degraded"
  | "recovering"
  | "down"
  | "paused"
  | "stopped";

interface TranscriptionHealth {
  state: TranscriptionHealthState;
  /** Epoch ms the current state began. */
  since: number;
  /** Why, as a closed set the renderer translates — never free text. */
  reason: HealthReason | null;
  /** What the widget offers: retry the engine, open the download, open permissions. */
  action: "retry-engine" | "download-model" | "open-permissions" | "open-settings" | null;
  /** Per channel: wanted, live, lost (reacquiring), silent, denied. */
  channels: Record<CaptureChannel, ChannelHealth>;
  /** Audio not transcribed this session, by cause — what `droppedCount` should have been. */
  lost: { segments: number; ms: number; lastAt: number | null };
  /** Audio time of the last appended speech event, for "transcript stopped at 10:32". */
  lastSpeechAt: number | null;
}
```

`HealthReason` covers: `model-missing`, `engine-missing`, `engine-crashed`,
`engine-wedged`, `crash-loop`, `mode-not-built`, `falling-behind`,
`segment-failed`, `input-lost`, `input-silent`, `all-inputs-lost`,
`permission-denied`, `waking-up`.

**Derivation** (pure, in a new `transcription-health.ts` in `overlay-core` so
it is unit-tested without Electron):

| State        | When                                                                                                                                                     |
| ------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `stopped`    | no session.                                                                                                                                              |
| `paused`     | the person paused capture.                                                                                                                               |
| `starting`   | first generation preparing (cold load ~8 s).                                                                                                             |
| `recovering` | a later generation preparing after a crash or wedge (ADR-0036), or capture re-acquiring every wanted channel.                                            |
| `down`       | supervisor gave up, model/engine missing, mode not built, or every wanted channel lost past its retries.                                                 |
| `degraded`   | engine live, but within the last 60 s audio was lost, the queue overflowed, a decode failed, or one wanted channel is lost/silent while another is live. |
| `live`       | engine ready, every wanted channel delivering frames, nothing lost in the last 60 s.                                                                     |

The 60 s decay is what clears `degraded` (and the stale `detail` of P2)
without a person having to dismiss it; the count stays in `lost`.

**What each surface shows.**

| State        | Widget dot / label (collapsed)                   | Widget expanded                                                                | Thread status line                               | Ask is told (D8)                                |
| ------------ | ------------------------------------------------ | ------------------------------------------------------------------------------ | ------------------------------------------------ | ----------------------------------------------- |
| `starting`   | neutral, "Starting transcription…"               | same, with elapsed seconds after 10 s                                          | "Preparing transcription…"                       | `starting`, nothing transcribed yet             |
| `live`       | "Listening" (as today)                           | as today                                                                       | "Listening" / "N pending" / "speech in progress" | `live`                                          |
| `degraded`   | amber, "Missed some audio" or "Mic disconnected" | which channel, how much was lost, since when                                   | adds "missed 12 s of audio (engine fell behind)" | `degraded` + `lost`                             |
| `recovering` | amber, "Reconnecting…"                           | "Transcription restarted (1 of 3)"; captured audio is being kept               | "Restarting the engine…"                         | `recovering`; the barrier waits for it, bounded |
| `down`       | red, "Not transcribing"                          | the reason in plain words + one action button (Retry / Download / Permissions) | the reason                                       | `down` + `since` + `lastSpeechAt`               |
| `paused`     | "Paused" (as today)                              | as today                                                                       | "Paused"                                         | `paused`                                        |

Widget priority (replaces `deriveSessionStatusKind`'s order): `down` →
Ask `failed` → Ask `thinking` → `recovering` → transcribing → `degraded` →
Ask `ready` → `paused` → listening. `down` outranks an Ask failure because it
persists and explains the failures that follow it; `degraded` sits below
work in progress because it is informational.

**Options considered.**

- _A. Health owned by main, derived from engine + capture reports_
  (recommended). Against: main must now trust renderer liveness reports, and
  a renderer that dies stops reporting — mitigated because a missing report
  _is_ the signal (a report older than 3 s marks channels `lost`).
- _B. Render engine state in the widget as is._ Against: the widget would
  need its own copy of the 60 s decay, the channel rules and the priority,
  and Ask (in main) would still not know about lost inputs.
- _C. Toasts on failure events._ Against: a toast is gone when the person
  looks back; the failures here last minutes.

**Logs.** `fail()`, every caught decode error, every restart, every health
transition and every gap get a structured record (`transcription.failed`,
`transcription.segmentFailed`, `transcription.restarted`,
`transcription.health`, `transcription.gap`), raw message logged before it
is made friendly (ADR-0027). User-facing text comes from i18n keys keyed by
`HealthReason`, never from `detail`, which fixes the "whisper-server" string
at the same time.

### 4.2 Supervised engine and per-decode deadline (P1, P6, P7, P10) — ADR-0036

**Run vs. generation.** A `Run` stays one per session (id, sequences,
`outstanding`, `seen`, waiters, queue). The child process becomes a
`generation` inside it:

1. Child exits after readiness, or the wedge rule fires → the run is **not**
   invalidated. The in-flight segment returns to the head of the queue
   (retried once; a second failure drops it as a gap — a malformed payload
   kills this server, per `sherpa-process.ts:23-25`, so a poison segment must
   not crash-loop). Queue and `outstanding` are kept; `status` →
   `recovering`.
2. Supervisor restarts with backoff 1 s, 5 s, 15 s. Restart intensity: more
   than 3 restarts in 5 minutes → `down` with `crash-loop` and the
   `retry-engine` action. This is OTP's restart-intensity rule
   (`intensity`/`period`), with backoff added because a ~8 s model load
   makes an immediate retry wasteful
   ([Erlang supervisor](https://www.erlang.org/doc/apps/stdlib/supervisor.md)).
3. Submissions are accepted during `recovering`; the queue bound (20 × up
   to 12 s) covers ~4 minutes of continuous speech, well beyond the backoff.
4. `down` from `model-missing` is retried automatically when the model
   download finishes; any `down` is retried by the widget's action, which is
   a new IPC `transcription:retry`. Both start a new generation in the same
   run, so capture needs no re-binding.
5. `fail()` remains, but only for terminal causes (`stop`, `mode-not-built`,
   supervisor giving up). Where it does fire, the run id stays the session's,
   so a Retry revives it rather than requiring a new session.

**Per-decode deadline.** `transcribe(wav, signal)` is called with a signal
that also aborts at `4 s + 0.5 × audioSeconds`, capped at 10 s (a 12 s
segment: 10 s; a 2 s segment: 5 s). Reference: p95 544 ms for v2 and a
median 84–230 ms for v3 on this hardware (ADR-0017, `sherpa-process.ts:78-81`),
so the deadline is ~20× the expected time and fires only on a real wedge.
A timeout counts as a failure; **two consecutive timeouts** are treated as a
wedged child: it is killed (SIGKILL) and the supervisor restarts it.

**Readiness and spawn (P10).** A 250 ms pause between probes (the pipeline
spec's own whisper rule), a `child.once("error")` that rejects the start
with the spawn error, and the stderr tail in the logged error.

**Orphans (P7).** Implement the pipeline spec §4 record for sherpa: on
spawn, write `<userData>/runtimes/sherpa-onnx.json`
(`{ pid, port, binaryPath, engineRunId, spawnedAt, ownerPid, ownerStartTime, childStartTime }`),
remove it on clean exit; on the next start, kill a recorded child only if the
PID exists, its executable path matches, its start time matches and the owner
is gone. Unknown identity is logged, never killed. Read process identity via
`ps -o lstart=,comm= -p <pid>` (macOS); no native dependency.

**Options considered.**

- _A. Generations inside one run_ (recommended). Against: the run's
  invariants (`stop()` reaps one handle; `prepare`'s invalidation branch
  owns the pre-readiness child) must now hold per generation, which is where
  bugs will hide; the tests in §6 target exactly those races.
- _B. A new run per restart_, with capture re-binding to the new run id from
  the state broadcast. Against: sequences restart, the settle barrier of a
  pending Ask is cancelled by the old run's invalidation, and queued audio is
  lost at every restart — the outcome this spec is trying to remove.
- _C. No automatic restart; `down` plus a Retry button._ Against: a person
  mid-interview will not look at the widget for minutes; most crashes seen so
  far are transient.
- _D. Keep a warm standby child._ Against: another ~1.2 GB resident for a
  rare event.

### 4.3 Capture input liveness (P3, P13 `speakingChannels`)

**Signals**, per channel, in `capture-engine.ts`:

| Signal                                                              | Meaning                                 | Response                                                                                                             |
| ------------------------------------------------------------------- | --------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| `track.onended`                                                     | source gone for good                    | flush the channel's VAD, tear the rig down, mark `lost`, re-acquire with backoff (0.5 s, 2 s, 5 s, then every 10 s). |
| `track.onmute` / `onunmute`                                         | source temporarily not delivering       | mark `silent` after 2 s muted; no re-acquire.                                                                        |
| `navigator.mediaDevices.ondevicechange`                             | devices added/removed/default changed   | re-enumerate; if the mic's device is gone → as `ended`; if the default input changed → per owner Q2.                 |
| `AudioContext.onstatechange` (`suspended`, `interrupted`, `closed`) | the context stopped rendering           | flush every open segment through the last frame; `resume()`; if not `running` in 2 s, rebuild the run.               |
| frame watchdog (every 1 s)                                          | no frame on a wanted channel for > 2 s  | as `statechange` — the backstop when no event fired.                                                                 |
| digital-silence detector                                            | exact-zero frames on the mic for > 10 s | mark `silent` (`input-silent`): a real microphone never produces exact zeros; quiet is not silence.                  |
| main `powerMonitor` `suspend` / `resume`                            | sleep / wake                            | on `suspend`, flush; on `resume`, wait 1 s and ask the capture owner to rebuild the run.                             |

The 1 s wait after resume follows Chromium's own macOS audio code, which
refuses to create streams during suspend and for a moment after resume
([Chromium review 135853022](https://codereview.chromium.org/135853022/)).
The `interrupted` context state exists in Chromium behind a flag
([commit](https://chromium.googlesource.com/chromium/src/+/9d9ac4bd6a1880869b59c96a5408d36ba445a012));
it is handled because it is free to, not relied on. The watchdog is what is
relied on.

System audio: a ScreenCaptureKit stream for a display that is unplugged
plausibly ends; re-acquisition asks main for the source again
(`getScreenSource(captureDisplayId)`) and falls back to the primary display
with a notice, consistent with the existing `display-removed` re-homing of
windows (`main/index.ts:750-753`).

**Reporting.** `reportCaptureState` gains `channels: Record<CaptureChannel,
ChannelHealth>` and a `lastFrameAt` per channel, and is sent on every change
and at least every 1 s while running. `captureEngine.stop()` sends a final
report with `speakingChannels: []` (fixes the sticky "speech in progress").
Main stops ignoring `captureErrors`.

**Options considered.**

- _A. Events + watchdog_ (recommended). Against: more moving parts in the
  capture engine, each needing a fake in tests.
- _B. Watchdog only._ Against: slower (2 s vs. immediate) and cannot tell an
  ended device from a stalled context, which need different responses.
- _C. Events only._ Against: none fires when the context stops rendering
  after sleep, which is the case that leaves a segment open.

The hub's media pipeline already records the `ended`-event pattern for screen
recording ([media-pipeline, "Recuperación de fallas"](https://github.com/csdev19/general-knowledge/blob/main/desktop/media-pipeline.md));
this applies it to a pipeline that must recover rather than stop.

### 4.4 Gap events (P1, P2, P6, P3) — ADR-0037

A new durable event:

```ts
interface GapEvent {
  t: number; // audio-time start of the lost span
  kind: "gap";
  channel: "mic" | "system";
  durationMs: number;
  reason:
    | "queue-overflow"
    | "decode-failed"
    | "decode-timeout"
    | "engine-down"
    | "input-lost"
    | "context-stalled"
    | "session-closed";
}
```

- Written by main when a segment is settled as dropped (overflow, failed,
  timed out, invalidated by `down`), with the segment's own audio times.
  Adjacent gaps on a channel within 2 s are coalesced so a long outage is
  one event, not twenty.
- Written for input loss from the capture report: from `lastFrameAt` to the
  first frame after re-acquisition.
- Not written for filter drops (`low-token-confidence`, junk): those are
  judged non-speech, and the log already records them.
- Thread: a one-line muted row, "12 s of their audio not transcribed (engine
  restarting)". Transcript markdown: one line. Model context
  (`bounded-transcript.ts`): `[gap: 12 s of them not transcribed]` in turn
  order. How Ask/Explain/Recap phrase it is the sibling spec's call.
- Live/stored equivalence (`thread-view.equivalence.test.tsx`) must cover
  the new kind.

**Options considered.**

- _A. Durable `gap` event_ (recommended). Against: a new event kind touches
  the store, the Thread, transcript markdown, the digest and the equivalence
  test; older app versions reading a newer session must ignore unknown kinds.
- _B. Counters in the health state only._ Against: gone after the session;
  the digest and the model read across the hole.
- _C. Mark the next speech event (`afterGapMs`)._ Against: a gap with no
  speech after it (the engine stayed down) is never recorded.

### 4.5 Ask contract (P1) — coordination only

`AskContextPreparation.prepare` returns, in addition to `pending`/`reason`,
the `TranscriptionHealth` snapshot taken after the barrier. Rules on this
side:

- No run or a dead run is **never** reported as complete: `pending: 0` with
  `health.state: "down"` is distinguishable from a live, settled transcript.
- During `recovering`, the barrier waits (still bounded by
  `ASK_PREPARATION_LIMIT_MS`) because the queued segments will be decoded
  when the next generation is ready.
- The flush request is skipped when no input is live, instead of waiting for
  a reply that a dead capture cannot send.

What the Ask then shows and whether it proceeds:
`2026-10-13-answer-stream-reliability.md`.

### 4.6 VAD flush overlap (P4)

In `vadFlush`, when the cutoff consumes every open frame:

- drop ring entries with `index <= cutoff`, and
- stay in `speech` with an empty segment starting at `cutoff + 1`, keeping
  `consecutiveSilenceFrames`.

This is exactly the state the max-length cut already produces when its
remainder is empty (`vad.ts:302-305`), and the silence branch already closes
such a segment without emitting audio (`:271`). Speech that continues is
appended to the open segment without re-confirmation; silence ends it with
nothing emitted.

Options: _A_ (above, recommended); _B_ clear the ring and go `idle` — against:
the next onset needs two frames to confirm and loses its attack (up to
40 ms), and pre-roll is then empty, so the first syllable after an Ask is
clipped; _C_ deduplicate text downstream — against: text overlap is fuzzy and
the timestamps still overlap.

### 4.7 Pause and Stop keep the last words (P8)

- `CaptureEngine` gains `stop({ flush: true })`: flush every rig through its
  last frame, submit, await `rig.pending`, then tear down. Pause uses it;
  the engine keeps running while paused, so the segment is transcribed.
- Stop: capture `stop({ flush: true })`, then the close path calls a new
  `transcriptionService.drain(3_000)` before `stop()`: wait for every
  outstanding sequence to settle or 3 s, whichever first; what is left is a
  `gap` with reason `session-closed`. The
  widget shows "Saving the last words…" during the drain. Owner question Q3.
- `stop()` stays as is for the quit path, where waiting is not acceptable.

### 4.8 Confidence gate measurement (P5)

1. Log every decoded segment at `debug` (`transcription.segmentScored`:
   channel, duration, char count, `meanTokenLogProb`, kept/dropped), so the
   margin of real speech is visible, not only the drops.
2. Build the corpus of owner Q5 (≈40 clips: Spanish, Spanglish, call audio
   through speakers and headphones, quiet answers) through the existing
   `tools/stt-bench` path, scoring each segment's mean log-prob against its
   checked transcript.
3. Change the threshold, or make it per channel, only through an ADR-0023
   amendment that cites that run. Not before.
4. Leave the junk-phrase list alone; do not add Spanish phrases without an
   observed hallucination.

Against measuring first: real Spanish speech may be dropped today. The
logging in step 1 is what tells whether it is, within a day of use, and it
ships in the first PR.

### 4.9 Echo filter (P11)

- Allow a mic turn to match a `them` turn up to 1.5 s **later** (negative
  delta tolerance), because the two channels' onsets differ by pre-roll and
  room noise.
- In `pump`, when the head of the queue is a mic segment and the queue holds
  a system segment whose `startedAt` is before the mic segment's `closedAt`,
  transcribe the system segment first. That restores "the system turn is
  known before the mic turn is judged" without a second queue.
- Do not lower 0.85. Measure Dice for speakers vs. headphones in the live
  test (§8) first; split-chunk echoes are a known residual.

Against: reordering means `speech` events may be appended slightly out of
audio order (they already can be across channels; `mergeTurns` sorts by `t`).

### 4.10 Download resume (P12)

- If the `.partial` size equals `entry.bytes`, skip the request and go
  straight to the hash; on match rename, on mismatch delete and restart.
- Treat `416` the same way: hash what is on disk; mismatch → delete and
  restart from zero.
- A `.partial` larger than `entry.bytes` is deleted.
- `parakeetStagedBytes` adds the size of an in-progress `<file>.partial`, as
  its comment says.

### 4.11 Small repairs (P9, P10, P13)

- `isSessionSettings` accepts a retired transcription mode, and the reader
  normalises it through `migrateTranscriptionMode`, so a pre-ADR-0025 session
  keeps its own reasoning mode for the digest.
- Engine-neutral messages and log fields: "The transcription engine stopped
  unexpectedly (exit code N)"; drop `vad` from `transcription.ready`.
- `gemini-live`: disabled in Settings with "not built yet" as on Home; Home's
  Start refuses a draft whose transcription mode has no engine, with the
  reason. A stored value still reaches `mode-not-built` → `down`, visibly.
  Owner Q4.
- `mergeTurns`: a turn's `endMs` is `max(event.t + event.durationMs)`; two
  same-speaker events more than 30 s apart start a new turn. Coordinate with
  the sibling spec, which also reads the bounded transcript.

## 5. Test plan (unit tests to add)

| File                                                                                 | Tests                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| ------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `packages/overlay-core/src/transcription-health.test.ts` (new)                       | each row of the derivation table; `degraded` decays after 60 s of no loss; `down` beats every other input; a capture report older than 3 s marks channels lost; `paused` beats `degraded`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `packages/overlay-core/src/vad.test.ts`                                              | flush at the last frame then continued speech → next segment starts at `cutoff + 1`, no shared frame index; flush then silence → no empty segment; flush mid-segment (remainder) unchanged.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `packages/overlay-core/src/echo-filter.test.ts`                                      | mic turn 1 s before the system turn is flagged; 2 s before is not; existing "repeat a question back" case still not flagged.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `packages/overlay-core/src/bounded-transcript.test.ts`                               | `endMs` uses `t + durationMs`; same speaker 31 s apart → two turns; gap events render one line in order.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `packages/overlay-core/src/speech-from-transcription.test.ts`                        | `onScored` fires for kept and dropped segments with the score.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `apps/desktop/src/main/transcription/transcription-service.test.ts`                  | child exit after readiness → `recovering`, queue kept, in-flight re-queued once; second failure of the same segment → gap, not a loop; 4th restart in 5 min → `down` + `crash-loop`; decode exceeding its deadline aborts and counts; two timeouts → child killed and restarted; `retry()` from `down` starts a generation in the same run; Ask waiter survives a restart and resolves when the new generation settles the segments; `stop()` during a restart's backoff reaps nothing twice; `drain(3000)` resolves early when settled and leaves gaps when not; every drop writes a gap with the segment's audio times; adjacent gaps coalesce; `fail()` and decode errors are logged. |
| `apps/desktop/src/main/transcription/sherpa-process.test.ts` (new)                   | probes are spaced ≥ 250 ms; a spawn `error` rejects the start instead of throwing; the record file is written on spawn and removed on exit.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `apps/desktop/src/main/transcription/engines.test.ts`                                | `cleanupOrphans` kills only a child whose pid, path and start time match and whose owner is gone; unknown identity is left and logged.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `apps/desktop/src/main/transcription/model-download.test.ts`                         | full-size `.partial` is hashed without a request; `416` → hash → rename or restart; oversize `.partial` deleted.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `apps/desktop/src/main/transcription/parakeet-download.test.ts`                      | staged bytes include an in-progress `.partial`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `apps/desktop/src/main/ipc/context-preparation.test.ts`                              | no run → result carries `health.state: "down"`, never a bare complete; `recovering` waits within the limit; no live input → no flush request.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `apps/desktop/src/shared/types/session.test.ts`                                      | a stored `local-whisper` session validates and normalises; `session-manager.test.ts`: the digest uses the session's own reasoning mode.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `apps/desktop/src/renderer/src/features/capture/capture-engine.test.ts`              | `ended` flushes the open segment, marks `lost`, re-acquires with backoff; context `suspended` → flush then `resume()`; watchdog fires after 2 s without frames; exact-zero mic frames for 10 s → `silent`; `stop({flush:true})` submits the open segment before teardown; `stop()` reports `speakingChannels: []`.                                                                                                                                                                                                                                                                                                                                                                       |
| `apps/desktop/src/renderer/src/features/widget/session-status.test.ts`               | the new priority order; `down` with an Ask `ready`; `recovering` vs. transcribing.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `apps/desktop/src/renderer/src/features/thread/engine-status-line.test.tsx`          | `degraded` shows what was lost while `status` is `ready`; the label comes from the reason key, never `detail`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `apps/desktop/src/renderer/src/features/thread/thread-view.equivalence.test.tsx`     | a `gap` event renders identically live and stored.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `apps/desktop/src/renderer/src/features/widget-surface/use-session-capture.test.tsx` | Pause submits the open segment; Stop flushes before the close IPC.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |

## 6. Manual live-test checklist

Run on the packaged build where noted, otherwise `bun run dev`. For each:
note the widget state, the Thread line, the transcript, and the
`transcription.*` records in `<userData>/logs/desktop-<date>.jsonl`.

- [ ] **Cold start.** Fresh `userData`, model absent → widget `down` /
      "Download the transcription model" with a working button; after the
      download completes, the session goes `starting` → `live` without
      restarting the session.
- [ ] **Cold start, model present.** `starting` for ~8 s, then `live`; an Ask
      in that window says transcription is still starting.
- [ ] **Engine kill.** `kill -9 <sherpa pid>` mid-sentence → `recovering`
      within 1 s, `live` again within ~10 s; the sentence spoken during the
      restart appears afterwards; no gap unless the queue overflowed.
- [ ] **Crash loop.** Kill the engine four times within 5 min → `down` with
      Retry; Retry brings it back.
- [ ] **Wedge.** `kill -STOP <sherpa pid>` → after ~two deadlines, child
      killed and restarted, gap recorded for the timed-out segments.
- [ ] **Orphan.** `kill -9` the Electron main process; relaunch → the old
      sherpa child is gone (check `ps`), and a `transcription.orphanReaped`
      record exists.
- [ ] **Device unplug.** USB mic unplugged mid-sentence → mic `lost` within
      2 s, the partial sentence is transcribed, the built-in mic is picked up
      (per Q2), a gap covers the dead span.
- [ ] **AirPods switch.** Connect AirPods mid-call; then disconnect them.
      Record which of `ended` / `devicechange` / silence occurs, and what the
      app does under the Q2 decision.
- [ ] **Display unplug.** Unplug the display system audio is captured from →
      system channel `lost`, re-acquired on the remaining display with a notice.
- [ ] **Sleep/wake.** Close the lid during a session for 1 min → on wake,
      `recovering`, then `live` within ~3 s; one `context-stalled` gap for the
      sleep span; no stuck "speech in progress".
- [ ] **Pause mid-sentence.** The words before Pause appear in the transcript.
- [ ] **Stop mid-sentence.** The words before Stop appear (per Q3); the close
      takes ≤ 3 s.
- [ ] **Ask mid-sentence.** The last word before the Ask appears once, not
      twice, in the transcript and the logged prompt.
- [ ] **Ask on a dead engine.** With the engine `down`, an Ask is told so (the
      sibling spec decides the rest).
- [ ] **Spanish and Spanglish.** Ten Spanish and ten mixed sentences: count
      drops in `transcription.segmentScored` and their scores.
- [ ] **Speakers vs. headphones.** The same call through speakers and through
      headphones: echo flags on `me` turns, Dice scores in the log.
- [ ] **Download interruption.** Turn Wi-Fi off at 50 %; Retry resumes. Quit
      the app during hashing; relaunch and Retry completes without a `416`
      failure.
- [ ] **`gemini-live`.** Not selectable in Settings; a stored value shows
      `down` / "not built" on the widget.
- [ ] **Packaged build.** The sherpa child starts from
      `Contents/Resources/engines` under the hardened runtime (confirms or
      refutes the `DYLD_LIBRARY_PATH` concern).

## 7. Implementation order

Each PR ships on its own and leaves the app no worse if the next never lands.

1. **Observability and safe fixes.** Logs for `fail()`/decode errors and
   `segmentScored`; engine-neutral messages; readiness backoff + spawn `error`
   listener; `speakingChannels` reset; retired-mode session settings;
   download `416` / full `.partial` / staged bytes. No behaviour a person
   sees, except fewer dead ends.
2. **No lost or duplicated words.** VAD flush fix (4.6); Pause flushes the
   open segment (4.7, first half).
3. **Health model, visible (ADR-0035).** `transcription-health.ts`, the
   extended state broadcast, widget priority and labels, Thread line, i18n
   (`en`/`es`), `prepare()` returning health (4.5). Uses today's engine and
   capture signals; `recovering` is unreachable until PR 4.
4. **Supervised engine (ADR-0036).** Generations, backoff, intensity limit,
   per-decode deadline, `transcription:retry`, retry after model download,
   orphan record and reaping.
5. **Input liveness.** Track/device/context handlers, watchdog,
   digital-silence detector, `powerMonitor` resume, re-acquisition, extended
   capture report. Depends on PR 3 to be visible.
6. **Gap events (ADR-0037).** Event kind, writers in main and from capture
   reports, Thread row, transcript markdown, bounded transcript, equivalence
   test. Coordinate the prompt rendering with the answer spec.
7. **Stop drain and `gemini-live` gating** (owner Q3, Q4).
8. **Echo ordering and `mergeTurns`.**
9. **Confidence-gate measurement.** Corpus, bench run, and an ADR-0023
   amendment only if the numbers say so.

## References

- `docs/specs/2026-09-04-live-transcription-pipeline-design.md` §4 (process
  lifecycle, orphan record), §7 (Ask cutoff), "Error handling".
- `docs/specs/2026-09-26-parakeet-v3-migration-guide.md` §4 items 3, 7, 8
  (bounded startup, "expose overload instead of silently dropping speech",
  test sleep/wake, device changes, process crash).
- ADR-0011, 0013, 0017, 0022, 0023, 0024, 0025, 0027.
- Hub: [local-speech-to-text](https://github.com/csdev19/general-knowledge/blob/main/desktop/local-speech-to-text.md),
  [media-pipeline](https://github.com/csdev19/general-knowledge/blob/main/desktop/media-pipeline.md),
  [main-process-architecture](https://github.com/csdev19/general-knowledge/blob/main/desktop/main-process-architecture.md),
  [error-handling-overhaul](https://github.com/csdev19/general-knowledge/blob/main/error-handling/error-handling-overhaul.md).
- External: [MDN `MediaStreamTrack` `ended`](https://developer.mozilla.org/en-US/docs/Web/API/MediaStreamTrack/ended_event),
  [Chromium AudioContext `interrupted` state](https://chromium.googlesource.com/chromium/src/+/9d9ac4bd6a1880869b59c96a5408d36ba445a012),
  [Chromium macOS audio suspend/resume handling](https://codereview.chromium.org/135853022/),
  [Electron `powerMonitor`](https://github.com/electron/electron/blob/main/docs/api/power-monitor.md),
  [Erlang/OTP supervisor restart intensity](https://www.erlang.org/doc/apps/stdlib/supervisor.md).

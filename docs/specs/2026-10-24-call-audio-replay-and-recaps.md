# Yui: call audio recording, Call replay and recaps — technical specification

**Status (2026-10-24):** Phases 1 to 4 are built, each on its own branch, and none is verified live. Phase 1 (record and listen) on `feat/desktop-call-audio-replay` (see `desktop/flow/call-replay.mdx`); the Call replay screen also carries the phase 2 review affordances (flags, edits, Review toggle, Subtitles, transcript and audio export). Phase 2 (transcript review: stored `confidence` and `words`, Review by confidence, karaoke by word time, the per-voice export as two Ogg Opus files) on `feat/desktop-call-replay-phase2`. Phase 3 (recaps with evidence) on `feat/desktop-call-replay-phase3` (ADR [0082](../adr/0082-call-recap-structured-with-evidence.md); see `desktop/flow/call-replay.mdx`, "The recap"). Phase 4 (parts and resuming a call) on `feat/desktop-call-replay-phase4`, which carries phases 2 and 3 merged under it ([ADR 0083](../adr/0083-a-call-continues-in-parts-inside-one-session.md); `desktop/flow/ending-a-session.mdx` "Continuing a call" and "Auto-close", `desktop/flow/call-replay.mdx` "A call in parts"): the recap of a resumed call covers every part (`coversParts`), and its evidence chips land in the right part. Phase 5 (the "Save call audio" decision at onboarding, App 7 Save Call Audio design) on `feat/desktop-call-replay-phase5-save-audio-onboarding`, built on phase 4: see the note under "Privacy, consent and retention". The implementation plan (`docs/plans/2026-10-24-call-audio-replay.md`) was deleted when phase 1 shipped; git keeps it.

Oct 24, 2026 · @Cristian · English translation of the owner's Spanish spec; decisions are unchanged. ADR: [0081](../adr/0081-call-audio-two-opus-tracks-opt-in-local.md).

## Repository reality (2026-10-24)

The spec below was written against assumptions about the code. These are the places where the repository differs; the plan executes phase 1 against the repository, not against the assumptions. The spec body stays as designed.

- **There is no SQLite.** The assumption "a SQLite database already indexes sessions and text segments" does not hold. Sessions are folders: `userData/sessions/<id>/` with `session.json`, `events.jsonl`, `transcript.md`, `digest.md`, `checklist.json`, `screenshots/`. The tables below map onto it: a call is a session folder; a part's audio lives in `sessions/<id>/audio/part-1/`; segments are the `speech` events already in `events.jsonl`; markers are the `ask` events; the new segment columns (`flagged`, `edited_text`) live in a sidecar `sessions/<id>/review.json`. Phase 1 adds no database. The `calls/` folder layout under "On disk" is replaced by `sessions/<id>/audio/`.
- **PCM is 16 kHz mono per channel**, not 48 kHz. The capture worklet emits 320-sample (20 ms) frames at 16 kHz. Opus accepts 16 kHz input; the recorder encodes what it gets and resamples to 48 kHz only if `AudioEncoder.isConfigSupported` refuses 16 kHz. One `AudioContext` carries both channels, so the two tracks share a sample clock.
- **The capture clock already exists.** `capture-engine.ts` stamps every speech onset as `clockOriginMs + startSample / 16` (epoch ms). The recorder stamps frames the same way and subtracts the session's `startedAt`. Timeline helpers are documented in `apps/desktop/src/shared/types/call-audio.ts`.
- **No per-segment confidence exists.** A `speech` event has `t`, `speaker`, `text`, `durationMs?`, `echo?`. The Review toggle uses the spec's heuristic (duration under 400 ms with more than 3 words, a word repeated 3 times, or an echo-flagged segment). Open point N1 stays open. (Phase 2, 2026-10-24: N1 is answered and speech events now carry `confidence?` and `words?`; see the note under "Open points".)
- **One part per session in phase 1.** The on-disk layout and the manifest already allow more parts (phase 4).
- **The proposed defaults are taken as confirmed:** two separate streams (mic and system are separate capture rigs), one `.mka` with two tracks, "Save call audio" Off by default, 30-day audio retention with transcripts kept.

## Scope and decisions

Yui saves the audio of each call as two separate tracks (Me = microphone, Them = system audio) in one local file per call part, synchronized to the millisecond with the transcript, and plays them together in the Call replay screen. On top of that base come recaps when a call ends and the ability to continue a call in parts. Screen is not recorded and recordings are not uploaded to Yui Cloud.

| ID  | Decision                                                                                        | Why                                                                                                                               |
| --- | ----------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| D1  | Audio yes, screen no (no snapshots in this phase either)                                        | Solves the real case: checking what was said against the transcript. Video multiplies size ×15 and adds nothing to that check     |
| D2  | Two independent mono tracks, never a mix                                                        | Every transcript segment already knows which channel it came from; a mix destroys that information and makes mute/solo impossible |
| D3  | One container per part: Matroska `.mka` with 2 Opus mono tracks (track 0 = me, track 1 = them)  | One file with a common write clock; mediabunny (already used in Kaipu) writes multi-track; the mixed export is derived            |
| D4  | Explicit opt-in recording, local by default, no automatic upload to Cloud                       | Consistent with the UX audit: listening is not recording; the recording indicator must be visible                                 |
| D5  | The transcript remains the source for answers and recaps; audio is evidence, not model input    | Keeps the current pipeline intact; audio is only forked and written                                                               |
| D6  | A call may have several parts (resume); 2 h suggested, manual up to 24 h, after that a new call | A call should map to one real conversation; continuity of context lives in the profile, not in the call                           |
| D7  | Recap when each part closes, covers the whole call, with evidence (segment ids) and regenerable | The recap is what gets read later; each sentence links to the exact second                                                        |

**Assumptions** (confirm before implementing):

- Mic and system audio reach Parakeet as two separate streams; the me/them label comes from the channel (current D6/N5), not from diarization.
- The app stays on Electron (main + renderer); if Yui migrates to Swift, the design holds by swapping mediabunny for AVAudioFile/AVAudioEngine.
- Parakeet runs locally and returns segments with offsets relative to the buffer it receives.
- A SQLite database already exists that indexes sessions and text segments. (See "Repository reality": it does not.)

**Open points**:

- N1 · Does Parakeet (in the current integration) expose per-token confidence? It defines how _flagged_ segments are marked (see Call replay UI).
  - **Answered (2026-10-24):** yes. Parakeet via sherpa-onnx's offline websocket server returns, per utterance, `tokens`, `timestamps` (seconds per token, relative to the submitted audio) and `ys_log_probs` (one log probability per token). A speech event now stores `confidence = exp(mean token log prob)`, clamped to 0..1, and `words: [{w, s, e}]` in ms from its `t`. Review flags `confidence < 0.6`; events without the field (older calls) keep the heuristic described under "Repository reality". The D25 drop gate (raw mean below -0.3) is unchanged. Not verified live on a recorded call.
- N2 · 1.5×/2× speed with preserved pitch requires time-stretch; phase 1 accepts a pitch change.
- N3 · Default audio retention (proposed: 30 days) separate from transcript retention (proposed: until the user deletes).

## Capture and recording

Recording is a second consumer of the same PCM buffer that feeds Parakeet today: each source (mic, system) is forked before any processing and encoded to Opus on its own track.

[Embedded diagram in the original: capture pipeline · 2 sources, one tee per lane, 1 container]

The two lanes are symmetric; transcription does not change. The recorder exists only if recording is enabled for that session (D4); otherwise the tee has no second consumer.

**Encoding parameters**

| Parameter   | Value                                                                    | Note                                                                                                      |
| ----------- | ------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------- |
| Sample rate | 48 kHz                                                                   | Native to Opus; resample at capture if the source delivers 44.1 or 16 kHz                                 |
| Channels    | 1 per track                                                              | Mono is enough for voice and halves the size                                                              |
| Codec       | Opus, VBR, `application: voip`                                           | Optimized for voice; ~32 kbps sounds clean enough for verification                                        |
| Bitrate     | 32 kbps (adjustable: 24 / 32 / 48)                                       | 32 kbps × 2 tracks ≈ 29 MB per hour of call                                                               |
| Frame       | 20 ms                                                                    | Granularity of seek and pts                                                                               |
| Container   | Matroska `.mka`                                                          | Supports N named tracks, per-track metadata, incremental writing; `.webm` is a valid subset if you prefer |
| Encoder     | WebCodecs `AudioEncoder` (renderer) or `libopus` via native code in main | WebCodecs already exposes Opus in Chromium and mediabunny consumes it directly                            |

**Incremental writing.** The muxer writes clusters every ~2 s and updates cues on close; if Yui closes badly, the file stays playable up to the last cluster and a recovery pass at startup rebuilds the index. Audio is never accumulated in memory.

**Estimated sizes** (60-minute call, two tracks): 24 kbps → 22 MB; 32 kbps → 29 MB; 48 kbps → 43 MB. At 32 kbps, 100 hours of calls take ~2.9 GB.

**Pause.** When paused, the recorder stops receiving chunks and the pts jumps on resume; the hole is recorded as a `gap` in the database (see Sessions) and the replay draws it as silence.

## Session clock and synchronization

All time in Yui is `session_ms`: milliseconds since `t0`, the monotonic instant the call part started. Audio and transcript are stamped with the same clock, so a click on a phrase lands on the same place in both tracks with no later correction.

**How time is assigned**

1. `t0 = performance.now()` (renderer) or `process.hrtime.bigint()` (main) when the part is created; a wall-clock `started_at` is also stored for display.
2. Each buffer delivered by CoreAudio/loopback arrives with its own capture timestamp; the tee converts it to `session_ms` and attaches it to the chunk. Both consumers (Parakeet, recorder) receive the same chunk with the same stamp.
3. The recorder writes each Opus frame with `pts = session_ms` of its chunk. The container stores pts per packet and does not assume continuity.
4. Parakeet returns segments with offsets relative to the buffer it received; the pipeline adds the `session_ms` of that buffer's start: `segment.start_ms = buffer.session_ms + offset`.
5. A marker (question to Yui, answer, flag) is stamped with the `session_ms` of the moment it happens.

**Drift between sources.** The mic and the system audio may run on slightly different clocks (±0.01 % is typical: ~36 ms per hour). Rule: position in the track is defined by the stamped `pts`, not by sample count. If there is a hole larger than 40 ms between two consecutive chunks of a source, the recorder inserts silence to cover it; if there is overlap, it drops the excess. This keeps both tracks aligned to the session clock without resampling.

**Accepted tolerances**

| What                                 | Tolerance | Why it is enough                                                        |
| ------------------------------------ | --------- | ----------------------------------------------------------------------- |
| Click on segment → audio start       | ±20 ms    | One Opus frame; inaudible                                               |
| Alignment between me and them tracks | ±40 ms    | Below the threshold at which a conversation sounds out of sync (~80 ms) |
| Per-word karaoke                     | ±150 ms   | Depends on Parakeet's word timestamps, which are approximate            |
| Playhead position on the waveform    | 1 px      | Recomputed from `AudioContext.currentTime` on every frame               |

**Pause and parts.** When paused, `session_ms` keeps running (it is real elapsed time); the recorder does not write and the pipeline does not transcribe. The hole is recorded as `gap(start_ms, end_ms)` and the replay paints it as silence of the real length. A new part (resume after End) starts its own `t0`; the replay concatenates parts with a visible separator and does not overlay them on one timeline.

## Data model

A call is a folder on disk and a row in `calls`; each part has its `audio.mka`; segments, markers and recaps live in SQLite and point to the audio by `(part_id, session_ms)`.

**On disk**

```
~/Library/Application Support/Yui/
  yui.sqlite
  calls/
    <call_id>/
      part-1/
        audio.mka          # 2 Opus tracks (me, them)
        peaks.bin          # precomputed waveform peaks, 2 tracks
      part-2/
        audio.mka
        peaks.bin
      exports/             # mixes or transcripts exported by the user
```

`peaks.bin` is generated when the part closes (or in the background the first time History opens): 50 peaks per second and track, normalized `Int8`, ~360 KB per hour. With it the waveform is drawn without decoding the audio.

**Tables**

| Table      | Key columns                                                                                                                                                                                                | Notes                                                                                                                                                |
| ---------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| `calls`    | `id`, `profile_id`, `title`, `started_at`, `ended_at`, `status` (active / paused / ended), `answer_engine`, `audio_saved` (bool)                                                                           | One per real conversation. `status` changes only by user action or auto-close (see Sessions)                                                         |
| `parts`    | `id`, `call_id`, `index`, `t0_wall`, `duration_ms`, `audio_path`, `tracks` (json: `[{idx:0, source:'mic', device:'MacBook Pro Mic'}, {idx:1, source:'system'}]`), `peaks_path`                             | One per recorded stretch. `tracks` documents what is in each track and which device it was                                                           |
| `gaps`     | `part_id`, `start_ms`, `end_ms`, `reason` (paused / dropout)                                                                                                                                               | Silences that are not real silence                                                                                                                   |
| `segments` | `id`, `part_id`, `track` (0 me / 1 them), `speaker_label` (null, 'S1', 'S2', 'other'), `start_ms`, `end_ms`, `text`, `edited_text`, `confidence`, `flagged` (bool), `words` (optional json: `[{w, s, e}]`) | What exists today plus `part_id`, `confidence`, `flagged`, `edited_text`, `words`. `text` is never overwritten: the correction goes in `edited_text` |
| `markers`  | `id`, `part_id`, `session_ms`, `kind` (ask / answer / screenshot / note), `payload` (json), `evidence_segment_ids` (json)                                                                                  | Yui's questions and answers during the call, with the segments they were based on                                                                    |
| `recaps`   | `id`, `call_id`, `version`, `created_at`, `engine`, `covers_parts` (json), `body` (structured json, see Recaps)                                                                                            | One row per generation; the latest `version` is current                                                                                              |

**Indexes**: `segments(part_id, start_ms)` for scroll and seek; `segments(part_id, flagged)` for the Flagged filter; `markers(part_id, session_ms)`. Text search with FTS5 over `segments(text, edited_text)` when search lands in History.

**Invariants**

- A `segment` belongs to exactly one part and one track; its `start_ms` falls inside `[0, part.duration_ms]`.
- `audio_saved = false` on `calls` implies that no part has an `audio_path`; the replay shows the state "Audio wasn't saved for this call".
- Deleting a call deletes its whole folder and all its rows in cascade; there is no orphan audio.

## Playback engine

Both tracks play against a single `AudioContext`: each decodes as a stream and schedules its blocks on the same clock (`audioContext.currentTime`), so they cannot drift apart. Two hand-synchronized `<audio>` elements are not used, and the whole call is not decoded into memory.

**Audio graph**

```
Track 0 (me)   → decoder → scheduler → GainNode(me)   ┐
                                                        ├→ GainNode(master) → destination
Track 1 (them) → decoder → scheduler → GainNode(them) ┘
```

- Decoder: `mediabunny` `Input` + `AudioSampleSink` per track, range reads from the `.mka`; delivers `AudioData`/`AudioBuffer` of ~1 s.
- Scheduler: keeps 3 s of audio ahead of the playhead. Each block is scheduled with `source.start(ctxTime)` where `ctxTime = anchorCtx + (block.pts_ms − anchorMs) / 1000`. `anchorCtx`/`anchorMs` are set on every play or seek; both tracks use the same pair of anchors.
- `GainNode(me)` / `GainNode(them)`: mute = gain 0, solo = the others at 0, slider = 0–1. Changes use `setTargetAtTime` (10 ms) to avoid clicks.
- Playhead: `session_ms = anchorMs + (ctx.currentTime − anchorCtx) × 1000`, computed in `requestAnimationFrame`. It is the single source of truth for the waveform, the transcript and the subtitles.

**Operations**

| Operation                           | What it does                                                                                                                             | Cost                                                    |
| ----------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------- |
| Play                                | Sets anchors, starts the scheduler of both tracks from the current `session_ms`                                                          | < 50 ms until audio is heard (decoding the first block) |
| Pause                               | `stop()` on all scheduled sources, saves `session_ms`                                                                                    | immediate                                               |
| Seek (click on waveform or segment) | Pause + clear queues + decode from the Opus frame nearest to `target_ms − 80 ms` (Opus pre-roll) + Play                                  | 50–100 ms; the listener does not notice the cut         |
| Segment loop                        | Seek to `start_ms`; on every frame, if `session_ms ≥ end_ms` → seek to `start_ms`                                                        | same as seek                                            |
| Speed 1.5× / 2×                     | Phase 1: `playbackRate` on each source (changes pitch). Phase 2: AudioWorklet with time-stretch (e.g. SoundTouch WASM) to preserve pitch | phase 1 trivial; phase 2 ~1 week                        |
| Waveform zoom / scroll              | Read-only on `peaks.bin`; does not touch the audio                                                                                       | render                                                  |
| Gap                                 | A `gap` plays as silence of the real length; the "skip silences" option omits it and moves the playhead                                  | none                                                    |

**Parts.** The replay loads the list of parts and treats them as one concatenated timeline with separators. Internally the scheduler operates on one part at a time; on reaching the end of a part it seeks to the start of the next. The UI shows time as `part · mm:ss` when there is more than one.

**Memory.** With 1 s blocks and 3 s of lookahead, the engine holds less than 2 MB of PCM per track at any moment, whether the call lasts 10 minutes or 4 hours.

**If Yui migrates to Swift**: `AVAudioEngine` with two `AVAudioPlayerNode`s on the same engine and `scheduleBuffer(at:)` with a common `AVAudioTime` replicates this design exactly.

## Call replay UI

The view is a client of the engine: it reads `session_ms`, `peaks.bin` and `segments`, and only emits commands (play, pause, seek, gain). Everything in the approved mockup is built from the data in the previous section; this table fixes what feeds each element and how it behaves.

| Mockup element                                       | Data                                                                                                    | Behavior                                                                                                                                                                                       |
| ---------------------------------------------------- | ------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Two waveform lanes (Me / Them)                       | `peaks.bin` per track, `tracks[].device` for the lane subtitle                                          | Drawn on `<canvas>`; at Fit zoom ~0.7 peaks per px are shown, at maximum zoom 50 peaks per second. A `gap` is painted as a flat band with a hatch pattern                                      |
| Single playhead                                      | engine `session_ms`                                                                                     | Vertical line crossing both lanes; recomputed on every `requestAnimationFrame`. Dragging = continuous seek with an 80 ms debounce                                                              |
| M / S / volume per lane                              | `GainNode(me)`, `GainNode(them)`                                                                        | Local state, does not persist. Solo on one lane implies mute on the other                                                                                                                      |
| Transport: ⟲ 10 s, play/pause, ⟳ 10 s, 1× 1.5× 2×    | engine                                                                                                  | `space` play/pause, `←/→` ±5 s, `⇧←/→` ±30 s, `J/K/L` optional                                                                                                                                 |
| Zoom / Fit                                           | UI only                                                                                                 | Wheel with `⌥` zooms centered on the cursor                                                                                                                                                    |
| Header: title, profile, date, duration, engine       | `calls` + `parts`                                                                                       | "Saved on this Mac" only if `audio_saved`; otherwise the state "Audio wasn't saved for this call" takes the lanes area                                                                         |
| Stats: `42 min · 312 segments · 3 flagged`           | `COUNT(*)` over `segments`                                                                              | Updates when flagging/unflagging                                                                                                                                                               |
| Filters All / Me / Them / Flagged                    | `segments.track`, `segments.flagged`                                                                    | The filter applies to the panel, not to the waveform or the audio                                                                                                                              |
| Segment list grouped by turn                         | `segments` ordered by `start_ms`; a turn = consecutive segments with the same `track` + `speaker_label` | Header `ME` or `THEM · SPEAKER 1`; virtualized (a long call has thousands of rows)                                                                                                             |
| Active segment highlighted                           | `start_ms ≤ session_ms < end_ms`                                                                        | Binary search over the sorted array on every frame; auto-scroll unless the user has scrolled (pill "Jump to now")                                                                              |
| Per-word karaoke                                     | `segments.words`                                                                                        | Only if Parakeet delivered word timestamps; otherwise the whole segment is highlighted                                                                                                         |
| Click on segment                                     | `start_ms`                                                                                              | `seek(start_ms)` and keeps playing both tracks                                                                                                                                                 |
| Hover: Play this segment · Mark as wrong · Edit text | engine + `segments.flagged` / `edited_text`                                                             | Play = segment loop; Edit opens inline, saves to `edited_text`, shows the original in a tooltip                                                                                                |
| Review (toggle)                                      | `segments.confidence`                                                                                   | Underlines in amber the segments with `confidence < threshold` (proposed: 0.6) or, if there is no confidence, with the heuristic: duration < 400 ms with > 3 words, or a word repeated 3 times |
| Violet markers on the waveform                       | `markers` with `kind = ask / answer`                                                                    | Click opens the question, the answer and the `evidence_segment_ids` highlighted in the transcript                                                                                              |
| Subtitles (mode)                                     | active segment                                                                                          | Collapses the panel; shows one line with the speaker label under the lanes; same data source                                                                                                   |
| Export ▾                                             | engine + `.mka` + `segments`                                                                            | _Audio mixed_ (mix to a mono `.m4a`/`.mp3` via `OfflineAudioContext`), _Audio per track_ (copy the `.mka` or extract two `.opus`), _Transcript_ (`.txt` / `.srt` / `.vtt` with speaker labels) |

**Required states**

- Loading: lane skeleton while `peaks.bin` is read (if it does not exist, it is generated and a progress bar is shown).
- Audio not saved: message in the lanes area; transcript and text export work the same.
- Only one track captured (e.g. Mic only): a single lane; M/S disappear.
- No flagged segments: the Flagged filter shows "Nothing flagged. Turn on Review to check low-confidence lines."
- Several parts: vertical separator labeled "Part 2 · resumed 13:40" in the waveform and in the transcript.

**Performance target**: open a 1 h replay in < 300 ms (peaks + first 200 segments), transcript scroll at 60 fps, audible seek in < 100 ms.

## Sessions: pause, end and resume

Yes, a call can be continued, and yes, a limit is needed: a call should correspond to one real conversation, because the recap, the title in History and the replay timeline only make sense that way. Continuity between different conversations is already solved by the profile (what was left open last time); the call does not need to be stretched.

[Embedded diagram in the original: call states · 4 states, resume with a limit]

Pause keeps the same part; End closes the part and generates the recap; Continue opens a new part of the same call while it is inside the window.

**Rules**

| Situation            | What happens                                                                                                    | Limit                                                                  |
| -------------------- | --------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------- |
| Pause (⌥P)           | Stops listening, transcribing and recording; `session_ms` keeps running; a `gap` is recorded                    | No limit while the app runs                                            |
| Auto-close           | The part moves to Ended on its own if: Yui quits, the Mac sleeps for more than 30 min, or the part reaches 8 h  | Avoids calls left open for days and endless audio                      |
| End                  | Closes the part, computes `peaks.bin`, generates the recap; the call is Ended                                   | —                                                                      |
| Suggested Continue   | Home shows «Continue Acme renewal? Ended 14 min ago» next to Start if the last call ended 2 h ago or less       | 2 h: covers the call that dropped and the «we'll continue after lunch» |
| Manual Continue      | From History, a «Continue call» button on the call, up to 24 h after its last End                               | 24 h: the same working day; beyond that it is a different meeting      |
| After 24 h           | The button changes to «New call with this profile»; the new call receives the previous recap as profile context | —                                                                      |
| Parts per call       | Maximum 10                                                                                                      | If someone resumes 10 times, it is no longer one conversation          |
| Total audio per call | Maximum 8 h (≈ 230 MB at 32 kbps)                                                                               | Protects disk and keeps the recap within what the engine can summarize |

**Why 2 h and 24 h and not other numbers.** They are initial values: 2 h is the time in which it is still clear that it is the same call; 24 h covers the meeting split over two days with the same people. Both live in a configuration constant and are tuned with usage data; they need not be exposed in Settings in phase 1.

**What a new part inherits**: the profile, the effective answers engine, the checklist with its state, and the previous transcript as Yui context (summarized if it exceeds the model window). It does not inherit the audio: each part has its own file.

## Recaps

The recap is generated when each part ends, covers the whole call (all parts up to that moment) and each point cites the segments it is based on, so from the recap you jump to the exact second of the audio. It is generated with the call's effective answers engine (Cloud, This Mac or Own key, respecting the profile's "local only") and can be regenerated by hand.

> **Note (2026-10-24, phase 3 as built; ADR 0082).** There are no segment ids in the repository, so "evidence: [segment_id]" is a 1-based number into the recap's own `segmentKeys` array, and `segmentKeys[n - 1]` is the segment's `speechSegmentKey` (`<t>:<speaker>`) in `events.jsonl`; `marker_id` works the same way through `markerKeys`. The model sees `[n] ME: text` with `n` at the start of the line. `recaps` is a folder, `sessions/<id>/recaps/v<N>.json`, with the state on `session.json` (`recap`). The recap runs after the digest, beside it, and does not replace it.

**When**

| Moment                            | Action                                                                                                                                    |
| --------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| End of a part                     | Generates recap `version = n+1` with `covers_parts = [1..n]`; the previous one stays stored                                               |
| Continue and a new End            | Regenerates covering all parts; the user sees the latest version and can open earlier ones                                                |
| Auto-close                        | Same as End; if the engine is unavailable (no network on Cloud, model not loaded), it stays `pending` and is generated when History opens |
| «Regenerate» button in the replay | New version with the current engine; useful after correcting segments (`edited_text`)                                                     |

**Model input**: segments in order, using `edited_text` when it exists, with a speaker prefix and `[id]` at the end of each line so the model can cite: `[1842] ME: So the way the term works is: the rate holds for the full two years.` The profile's checklist (with its state at close) and the profile's notes are added as context, and the question `markers` as «what the user needed to know».

**Pipeline by size**

| Transcript size              | Strategy                                                                                                                                                                             |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Up to ~25 min (≈ 4 k tokens) | A single model call                                                                                                                                                                  |
| 25 min to 4 h                | Map-reduce: windows of ~15 min with 2 min overlap → partial summary with its ids → final reduction that keeps the ids. With local Qwen 4B each window is limited to 3 k input tokens |
| More than 4 h                | Same, but the reduction is done in two levels (per hour, then global)                                                                                                                |

**Structured output** (`recaps.body`, JSON validated with Zod; if the model does not return valid JSON it retries once and then stores plain text marked `unstructured`):

```
{
  summary: string,                       // 3–5 sentences
  decisions: [{ text, evidence: [segment_id] }],
  open_items: [{ text, owner?: 'me' | 'them', evidence }],
  action_items: [{ text, owner?, due?: string, evidence }],
  questions_asked_to_yui: [{ marker_id, question, answered: boolean }],
  checklist: [{ item, status: 'done' | 'open' | 'skipped', evidence? }]
}
```

**Evidence.** Each `evidence` points to `segments` ids; the recap UI shows the point with a «12:53» chip that seeks in the replay and highlights the segment. A point without valid evidence (nonexistent id) is shown anyway, but without a chip, and counts as a quality failure in the local logs.

**What the recap does not do**: it does not rewrite the transcript, does not invent participant names (it uses «Speaker 1» when there is no name), and is not sent to Yui Cloud unless the chosen engine is Cloud, and in that case only the text travels, never the audio.

**Reference cost** (1 h call, ~9 k transcript tokens): Cloud/DeepSeek ≈ 12 k total input tokens with map-reduce; This Mac with Qwen 4B on an M4 Pro ≈ 40–60 s of generation in the background, with the recap marked «Generating…» in History in the meantime.

## Privacy, consent and retention

Recording is an explicit user decision, visible throughout the call, local by default and with its own retention, separate from the transcript's. Listening (transcribing) and recording (saving audio) are two different things and the interface never mixes them.

**Controls**

| Where                       | Control                                                              | Default                                                                 | Behavior                                                                                                     |
| --------------------------- | -------------------------------------------------------------------- | ----------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| Settings → Audio and screen | «Save call audio» (switch)                                           | Off in the first version; onboarding offers it once with an explanation | It is the default for new calls                                                                              |
| Profile                     | «Save audio: Use default / Always / Never»                           | Use default                                                             | «Never» wins over the global setting; useful for sensitive profiles                                          |
| Home → Audio tile           | Shows «Mic + call audio · saving» or «· not saving»                  | —                                                                       | The user sees before Start whether that call will save audio                                                 |
| During the call             | Red dot + «Saving audio» in the rail; ⌥P also pauses recording       | —                                                                       | Audio is never recorded without an indicator; the indicator is not hidden in the user's own Hidden rail mode |
| Settings → Privacy and data | «Keep call audio for: 30 days / 90 days / Until I delete it»         | 30 days                                                                 | Independent of «Keep transcripts for» (default: Until I delete it)                                           |
| Replay                      | «Delete audio» (keeps the transcript) and «Delete call» (everything) | —                                                                       | Confirmation with the exact size; irreversible                                                               |

**What leaves the Mac and what does not**

- Audio is never uploaded: not to Yui Cloud, not to the BYOK provider. The only remote consumer is text (transcript, notes, recap), and only in Cloud or Own key modes, as today.
- Audio export is a user action that produces a file in the folder they choose; Yui keeps no copy in `exports/` unless the user asks.
- The overlay's Hidden mode changes nothing of the above: it hides the window in captures and does not affect what is heard or saved.

**Third-party consent.** Recording other people may require notifying them or asking for consent depending on jurisdiction; Yui cannot decide that for the user. When «Save call audio» is turned on for the first time, a sheet is shown: what is saved, where, for how long, and a line reminding that notifying participants is the user's responsibility. An optional «Remind me to say I'm recording» reminder may appear when pressing Start with recording active (phase 2).

> **Note (2026-10-24, phase 5 as built; ADR 0081 amendment).** The decision now meets people on day one, preselected on: the setup wizard has a fourth stage, "Save call audio" (stage 3 of 4, before First conversation), and people who finished setup before it existed see a one-time "New: save call audio" sheet over Home. Both show the same four facts (what · where · how long · what never happens) and the responsibility line as Settings' consent sheet, from one component, with the switch on by default. Continue/Turn on with the switch on records consent and turns saving on; "Skip for now"/"Not now" only record that the question was answered (`callAudioPromptSeen`). `saveCallAudio` stays `false` on disk until someone says yes. The first call that saves audio shows a one-time note in the expanded rail for 10 s (`callAudioFirstStartNoteSeen`). The optional Start reminder above is still not built. Not verified live.

**Retention in practice.** A job at app start (and every 24 h) deletes `audio.mka` and `peaks.bin` for parts whose date exceeds the period, sets `audio_saved = false` and leaves the transcript and the recap intact. Calls marked «Keep» in History are excluded from automatic deletion.

**Backup.** Audio lives in `~/Library/Application Support/Yui/calls/`, which Time Machine includes by default. If the user does not want that, the «Exclude audio from backups» setting adds the attribute `com.apple.metadata:com_apple_backup_excludeItem` to the `calls/` folder (phase 2).

## Implementation plan

Four sequential phases; the first delivery already allows recording and listening with the synchronized transcript, which is the value to validate. The following phases add review, recaps and resume without touching what came before.

| Phase                 | Delivery           | Includes                                                                                                                                                                                                                                                         | Acceptance criterion                                                                                                                                                                                                                           |
| --------------------- | ------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1 · Record and listen | Basic audio replay | PCM tee, Opus encoder, 2-track `.mka` muxer, `parts` + `gaps` in SQLite, `peaks.bin`, playback engine, Call replay with lanes, playhead, transport, M/S, click on segment, «Audio wasn't saved» state, «Save call audio» switch, red indicator, 30-day retention | A 1 h call opens in < 300 ms, a click on any segment plays both tracks from within ±20 ms of its start, and the two tracks never drift more than 40 ms apart across the whole call (measured with a reference tone injected into both sources) |
| 2 · Review            | Transcript review  | `confidence`, `flagged`, `edited_text`, `words`, filters, Review toggle, segment loop, karaoke, Subtitles mode, `.srt` / `.vtt` / mixed audio / per-track export                                                                                                 | Flagging, correcting and exporting works without reloading; the `.srt` export opens in VLC with correct timings                                                                                                                                |
| 3 · Recaps            | Recap on close     | Map-reduce pipeline, Zod output, `recaps` with versions, evidence chips that seek, Regenerate, `pending` queue when the engine is unavailable                                                                                                                    | A 1 h call produces a recap in < 90 s on This Mac and every decision has at least one valid evidence chip                                                                                                                                      |
| 4 · Resume            | Parts              | Suggested Continue (2 h) and manual (24 h), auto-close, part separators in replay and transcript, context inheritance, recap covering all parts                                                                                                                  | Closing, resuming 10 minutes later and closing again produces a recap that cites segments from both parts                                                                                                                                      |

**Risks and mitigations**

| Risk                                                         | Impact                  | Mitigation                                                                                                                                                           |
| ------------------------------------------------------------ | ----------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| The tee introduces latency or chunk loss in transcription    | Parakeet loses audio    | The recorder consumes from its own queue with backpressure; if its queue exceeds 5 s it drops recorder audio and records a `dropout`, never blocking the transcriber |
| WebCodecs `AudioEncoder` unavailable in the Electron version | No Opus in the renderer | Fall back to `libopus` via `node-opus`/N-API in main; same container                                                                                                 |
| Word timestamps missing in the Parakeet integration          | No karaoke              | Degrades to highlighting the whole segment; N1 confirms it before phase 2                                                                                            |
| `.mka` file corrupted by abrupt close                        | Replay does not open    | Clusters every 2 s + index repair on open; automated test that kills the process mid-recording                                                                       |
| Slow local recap on M4 Pro with long calls                   | User waits              | Background generation with a «Generating…» state; map-reduce window tuned to the model                                                                               |
| User records without notifying third parties                 | Legal risk for the user | Consent sheet on enabling, permanent indicator, optional reminder (phase 2)                                                                                          |

**Decisions that need your confirmation before phase 1** (taken as confirmed in the plan; see "Repository reality")

- [ ] The two streams reach Parakeet separately today (if there is a mix in «Both channels», the tee must hook in before it)
- [ ] A single `.mka` container with two tracks (vs. two files)
- [ ] «Save call audio» starts Off by default
- [ ] Resume windows: 2 h suggested, 24 h manual, 10 parts, 8 h of audio
- [ ] Audio retention 30 days by default, transcript without expiry

# Call audio and Call replay — implementation plan

Working document. The PR that ships the last step deletes it; git keeps it.

Spec: `docs/specs/2026-10-24-call-audio-replay-and-recaps.md` (phases 1–4; this
plan executes **phase 1 "Record and listen"** plus the Call replay screen as
designed, which carries a few phase 2 affordances listed below). Design: Claude
Design project "Asistente invisible para screenshots", files
`App 6 Call Replay.dc.html` and `CallReplayScene.dc.html` (map in
`docs/specs/2026-10-16-claude-design-project-map.md`). ADR: 0081 (recorded as
part of this work).

## What the repo actually has (deviations from the spec's assumptions)

- **There is no SQLite.** Sessions are folders: `userData/sessions/<id>/`
  with `session.json`, `events.jsonl` (speech, gap, ask, screen… events),
  `transcript.md`, `digest.md`, `checklist.json`, `screenshots/`
  (`packages/overlay-core/src/session-store.ts`, flow page
  `desktop/flow/ending-a-session.mdx`). The spec's `calls`/`parts`/`segments`
  tables map onto this: a call is a session folder, a part's audio lives in
  `sessions/<id>/audio/part-1/`, segments are the `speech` events already in
  `events.jsonl`, markers are the `ask` events, and the spec's new columns
  (`flagged`, `edited_text`) live in a sidecar `review.json`. No new database.
- **PCM is 16 kHz mono per channel**, not 48 kHz: the capture worklet emits
  320-sample (20 ms) frames at `SEGMENT_SAMPLE_RATE` (`pcm-tap.worklet.ts`,
  `frame-size.ts`). Opus accepts 16 kHz input; the recorder encodes what it
  gets and resamples to 48 kHz only if `AudioEncoder.isConfigSupported`
  refuses 16 kHz. One `AudioContext` carries both channels, so the two tracks
  share a sample clock (no inter-track drift to correct).
- **The clock already exists.** `capture-engine.ts` stamps every speech
  onset as `clockOriginMs + startSample / 16` (epoch ms; `rig.clockOriginMs`
  anchored on the channel's first frame). The recorder stamps frames the same
  way and subtracts the session's `startedAt`; see "Timeline" in
  `apps/desktop/src/shared/types/call-audio.ts`.
- **Transcription today has no per-segment confidence on the event**
  (`SpeechEvent` has `t`, `speaker`, `text`, `durationMs?`, `echo?`). The
  Review toggle uses the spec's heuristic (duration < 400 ms with > 3 words,
  or a word repeated 3 times, or `echo`). Spec open point N1 stays open.
- **Parts:** phase 1 writes exactly one part per session; the on-disk layout
  and manifest already allow more (phase 4).
- Spec "decisions that need confirmation" are taken at their proposed values:
  two separate streams (confirmed: mic and system are separate rigs), one
  `.mka` with two tracks, "Save call audio" Off by default, 30-day audio
  retention with transcripts kept.

## The contract (already on the branch)

`apps/desktop/src/shared/types/call-audio.ts` is the single source of truth
for: track order, file layout, manifest shape, IPC payloads, settings fields,
the `ReplayEngine` interface and `ReplayAudioSource`. It is wired into
`IPC_CHANNELS` (`ipc.ts`), `DesktopApi.callAudio` / `DesktopApi.sessionReview`
(`electron-api.ts`), the preload, `AppSettings` (`saveCallAudio`,
`callAudioConsentAcknowledged`, `callAudioRetentionDays`),
`SessionSettings.saveCallAudio`, the settings store defaults and the renderer
test fake. Do not redefine any of these in a feature folder; extend the
contract file if something is missing and say so in the PR body.

## Ground rules for every work package

- `bun run verify` green in your worktree before you report; the app must stay
  usable with the feature off (`saveCallAudio: false` → nothing changes).
- The renderer never touches Node. Every id crossing IPC is a session id
  validated with `isValidSessionId`; main resolves paths.
- No OS-native popups in the renderer (ADR-0073): no `title` tooltips, no
  native `<select>`; the design's hover tooltips become in-DOM elements.
  `cursor: pointer` on controls is fine (ADR-0080 handles hidden mode).
- i18n: every new UI string in `packages/i18n/messages/en.json` and `es.json`
  (nested keys; follow the `history.*` / `settings.*` namespaces).
- Tests first, named after the failure they prevent. Pure logic in plain `.ts`
  modules with unit tests; React with Testing Library through
  `src/renderer/src/test/render.tsx` and the fake API.
- Everything committed is English. Commit on your branch; do **not** push.
  The coordinator merges the branches into `feat/desktop-call-audio-replay`.

## Work packages (parallel; each in its own worktree and branch)

### WP1 — Recorder (rail window) + call-audio store (main) · branch `wp1-recorder`

Owns: `apps/desktop/src/renderer/src/features/recording/` (new),
`apps/desktop/src/main/call-audio/` (new), `apps/desktop/src/main/ipc/call-audio.ipc.ts`
(new), the `registerCallAudioIpc(...)` call in `src/main/index.ts`, the hook
in `capture-engine.ts` that exposes frames to a second consumer, the rail's
"Saving audio" indicator in `features/widget/widget.tsx`, and `mediabunny` as
a desktop `devDependency` (renderer-only; it is bundled).

1. **Tee.** Add an optional frame listener to the capture engine
   (`onFrame(channel, frame: Float32Array, frameEpochMs)`, called from the
   worklet `onmessage` path next to `rig.vad.pushFrame`, using the same
   `clockOriginMs` arithmetic as speech onsets). The listener must never
   block or throw into the VAD path. Muted mic frames are silent frames (the
   transcript already treats them so); a paused session delivers no frames.
2. **Recorder** (`features/recording/call-recorder.ts`): started by the
   session window when `sessionSavesCallAudio(session.settings)`; stopped on
   End (before `session:close`, so the manifest is complete when History
   relists). Per track: queue → `AudioEncoder` (Opus, mono, `DEFAULT_CALL_AUDIO_BITRATE`,
   `application: "voip"` if the implementation accepts it) → mediabunny
   `Output` with `MkvOutputFormat` (`.mka`; prefer the append-only/streamable
   option so a crash leaves a readable file) and a `StreamTarget` whose
   chunks go to `window.api.callAudio.write` with their position. Timeline:
   `sessionMs = frameEpochMs - session.startedAt`; gaps > 40 ms between
   consecutive frames of a track are filled with silence; overlaps are
   dropped; a track with no frames yet is padded from 0. Peaks: one `Int8`
   per 20 ms frame per track (max |sample| × 127), interleaved as the contract
   says, flushed every ~2 s. Backpressure: if a track's queue exceeds
   `CALL_AUDIO_MAX_QUEUE_MS`, drop and record a `dropout` gap; never slow the
   transcriber. Pause/resume (`capture-engine.stop({flush}) / start`) records a
   `paused` gap and keeps the timeline running. On stop: flush encoders,
   `output.finalize()`, `callAudio.endPart` with duration and gaps.
3. **Store** (`main/call-audio/call-audio-store.ts`): pure functions over a
   `sessionsRoot`: `beginPart`, `write` (positional `fs.write` on an open fd,
   append when `position === null`), `endPart` (fsync, sizes, manifest
   `complete`), `readManifest`, `readRange`, `deleteAudio` (removes the
   `audio/` files, writes a `deleted` manifest, broadcasts `call-audio:changed`),
   `runRetention(now, retentionDays)` (every `complete` manifest whose
   session `endedAt` is older than the retention → `deleteAudio(reason:
"retention")`; run at launch and every 24 h; skipped when `null`).
   `deleteSession` (existing) already removes the folder, so audio goes with a
   deleted call. `saveExport` uses Electron's `dialog.showSaveDialog` on the
   main window and writes the bytes.
4. **IPC** (`call-audio.ipc.ts`): the writer channels accept only the active
   session's id (from `SessionManager`) and only from the session window;
   read channels accept any valid stored id. Register it in `index.ts` with
   `sessionsRoot`, `getCurrentSessionId`, `settings` (for retention) and
   `broadcast`.
5. **Indicator**: while the recorder runs, the rail shows a red dot and
   "Saving audio" (expanded) / the red dot alone (slim), also in hidden mode;
   it dims while paused. No cursor change, no tooltip.
6. **Tests**: store (temp dir: begin/write/end round-trip, positional writes,
   range reads past EOF, delete, retention picks the right sessions);
   recorder timeline math (gap fill, overlap drop, peak index, backpressure)
   as pure functions; IPC refuses another session's id.
   Not verified live: real `AudioEncoder` output. Say so in the report.

### WP2 — Replay engine (renderer) · branch `wp2-engine`

Owns: `apps/desktop/src/renderer/src/features/replay/engine/` (new). Depends
only on the contract and `mediabunny`.

- `createReplayEngine({ source: ReplayAudioSource, manifest, partIndex,
createAudioContext? })` implementing `ReplayEngine` exactly as declared.
- Decoding: mediabunny `Input` over a custom source built on
  `ReplayAudioSource.read` (range reads; never the whole file), one
  `AudioSampleSink`/decoder per track; blocks of ~1 s; 3 s lookahead.
- Scheduling: one `AudioContext`; `anchorCtx`/`anchorMs` fixed on every
  play/seek and shared by both tracks; `source.start(anchorCtx + (pts −
anchorMs) / 1000 / rate)`; per-track `GainNode` → master → destination;
  mute = gain 0, solo = others 0, `setTargetAtTime` 10 ms.
- `positionMs` is derived from `audioContext.currentTime` (never a timer);
  `snapshot()` is cheap enough to call every animation frame. Seek: pause,
  clear queues, decode from the keyframe ≤ target − 80 ms, resume if it was
  playing. Loop: when position ≥ end → seek(start). Rate: `playbackRate`
  (pitch changes; phase 1).
- Memory: < 2 MB PCM per track in flight regardless of call length.
- Also export helpers in `features/replay/engine/export-audio.ts`:
  `renderMixedWav(source, manifest)` (OfflineAudioContext → 16-bit WAV) and
  `copyTracksFile` (the `.mka` bytes as-is) — the UI calls them for Export.
- Tests: scheduler math and mixer state as pure functions; an engine test
  against a fake decoder + fake `AudioContext` for play/pause/seek/loop
  transitions. Document what could not run in jsdom.

### WP3 — Call replay page (renderer) · branch `wp3-replay-ui`

Owns: `apps/desktop/src/renderer/src/features/replay/` except `engine/`
(`replay-page.tsx`, `waveform-lanes.tsx`, `transport.tsx`,
`transcript-panel.tsx`, `replay-transcript.ts`, `replay.module.css`,
`engine/mock-replay-engine.ts` — the only file it adds under `engine/`),
`packages/overlay-core/src/replay-transcript.ts` if the pure segment logic
belongs there, the route from History (`history-page.tsx` / `call-page.tsx`:
opening a past call shows the replay page; the existing Summary and Answers
cards move below or into the page as the design's layout allows),
`apps/desktop/src/main/ipc/session-review.ipc.ts` (new) and its register call.

Build against the `ReplayEngine` interface with the mock engine (timer-based,
same snapshot shape). Integration with WP2's real engine is one `createReplayEngine`
call in `replay-page.tsx` behind `callAudioAvailable(manifest)`.

Design brief (from `CallReplayScene.dc.html`; dark shell, Niway tokens,
violet accent only on the primary control):

- **Header**: back link "History", title, meta line
  (`profile · date · duration · Answers in <engine>`), green chip
  "Saved on this Mac" (only when audio is available), "Subtitles" toggle
  (only with audio), "Export ▾" in-DOM menu with: "Audio · mixed — One file,
  as you heard it", "Audio · Me and Them separately — Two files, same
  length" (hidden when only one track), "Transcript — Text with timestamps
  and speakers" (`.txt`, `.srt`, `.vtt`). Add "Delete audio" (keeps the
  transcript, confirmation names the size from `part.bytes`) and the existing
  "Delete call".
- **Lanes** (`<canvas>` from `peaks.bin`): two rows 64 px, left column 164 px
  with the dot + name (`Me` lavender `#C3A6FF`, `Them` cyan `#00E5FF`) and
  source subtitle (`tracks[].device` or "Call audio"), `M`/`S` buttons and a
  thin volume bar (0–1, drag). Past-playhead bars brighter than future ones;
  muted lane dims. Tick row above (6 labels). Gap spans drawn as a flat
  hatched band. Ask events (`kind: "ask"`) as violet dots on the top edge of
  the Me lane; click opens the "Yui answered at mm:ss" card with question,
  answer and the segment it followed. Single white playhead with a round
  head crossing both lanes; click/drag anywhere on the lanes seeks (80 ms
  debounce while dragging). A missing track shows one lane with "Not
  captured for this call" and hides M/S.
- **Transport**: ⟲ 10 s, play/pause (40 px violet `#7A00FF`), ⟳ 10 s,
  `mm:ss / mm:ss` mono, state hint (`paused` / `looping this segment` /
  `scrubbing`), speed chips `1× 1.5× 2×`, zoom slider with `Fit` label and
  `⌥`+wheel zoom centred on the cursor. Keys: `space` play/pause, `←/→` ±5 s,
  `⇧←/→` ±30 s.
- **Transcript panel** (400 px, right): stats `42 min · 312 segments · 3
flagged`; "Review" toggle (amber when on: flagged lines get a dotted amber
  underline and a `circle-alert` icon); filter chips `All / Me / Them /
Flagged` with counts (Them hidden when not captured). Rows grouped by turn
  (consecutive segments with the same speaker) under an uppercase coloured
  header `ME` / `THEM`; each row: mono time, text, left border in the lane
  colour when active, lane-tinted background when active, word highlight
  advancing by elapsed fraction (no word timestamps exist). Click a row →
  seek and play. Hover actions (in-DOM): "Play this" (loop the segment),
  "Mark as wrong" (toggles `flagged` via `sessionReview.patch`), "Edit text"
  (inline editor; saves `edits`; original shown in an in-DOM tooltip). Empty
  Flagged state: "Nothing flagged — Every segment came through with good
  confidence. Turn on Review to double-check anyway." Auto-scroll follows the
  active row until the person scrolls; then a "Jump to now" pill.
  Virtualise when > 300 rows.
- **Subtitle mode**: panel collapses, one centred card under the lanes with
  the speaker label and the current line, word highlighted.
- **No audio**: dashed card "Audio wasn't saved for this call. — Recorded
  before saving audio was on. The transcript is complete; you can read it and
  export it." Transcript, Review, filters and transcript export still work;
  no lanes, no transport, no Subtitles, no audio export.
- **Loading**: lane skeletons while `peaks.bin` loads.
- A toast (in-DOM, bottom centre) confirms exports and edits.

Segments: `replay-transcript.ts` turns `SessionEvent[]` + `startedAt` into
`ReplaySegment { key, track, startMs, endMs, text, editedText?, flagged,
suspect }` sorted by `startMs` (`endMs = startMs + durationMs`, default 2 s
when absent), with `turnsOf(segments)`, `activeSegmentAt(segments, ms)`
(binary search) and `suspectSegment(segment)` (the heuristic above).
Transcript export: `.txt` (`[mm:ss] Me: …`), `.srt`, `.vtt` with speaker
labels and `editedText` when present.

Tests: segment derivation and heuristic; `.srt`/`.vtt` formatting; the page
with the mock engine (play lights the active row, click seeks, filters,
Review, Flagged empty state, no-audio state, mic-only state, export menu
items); `session-review.ipc` round-trip in a temp dir.

### WP4 — Settings, consent, Home tile, profile override · branch `wp4-settings`

Owns: `features/settings/audio-section.tsx` ("Save call audio" switch and the
one-time consent sheet, an in-DOM dialog: what is saved, where, how long, and
that telling participants is the person's responsibility; sets
`callAudioConsentAcknowledged`), `features/settings/data-section.tsx` ("Keep
call audio for: 30 days / 90 days / Until I delete it", in-DOM segmented
control, default 30), `features/home/*` (the Audio tile reads
`Mic + call audio · saving` / `· not saving`; `use-session-draft.ts` seeds
`saveCallAudio` with `resolveSaveCallAudio(settings.saveCallAudio,
profile.audioSaving)`), `features/profiles/profile-editor.tsx` ("Save audio:
Use default / Always / Never"), the profile document field `audioSaving`
(`packages/overlay-core/src/profile.ts` frontmatter, round-tripped; and the
`ProfileSummaryDto`/`ProfileDto` in `shared/types/profiles.ts` + `profiles.ipc.ts`),
`main/session/session-manager.ts` `sessionSettingsFrom` (copies the global
default for callers that start without settings), and the onboarding's one
mention if the wizard has an Audio step (offer the switch once, default off).
Tests: resolve precedence (never wins), consent shown once, tile copy, profile
round-trip, patch validation of the three fields.

### WP5 — Documentation · branch `wp5-docs`

- `docs/specs/2026-10-24-call-audio-replay-and-recaps.md`: the owner's spec,
  in English, with a status banner ("Phase 1 in progress on branch …; phases
  2–4 designed, not built") and a "Repository reality" note mirroring the
  deviations section above. Keep every decision, table and number.
- `docs/adr/0081-call-audio-two-opus-tracks-opt-in-local.md`: decisions D1–D5
  and D7's shape as one ADR (context, decision, alternatives rejected —
  mixed track, two files, screen video, cloud upload —, consequences,
  non-goals, reopen condition). Status: accepted, implementation on this
  branch; "not verified live" where true.
- New flow page `apps/documentation/src/content/docs/desktop/flow/call-replay.mdx`
  (the screen, states, keys, data) and edits to `settings.mdx` (Audio and
  screen, Privacy and data), `home.mdx` (Audio tile), `live-session.mdx`
  (Saving audio indicator, pause), `ending-a-session.mdx` ("What is saved"
  gains `audio/`; the sentence "Audio is never stored" becomes conditional),
  `desktop/flow/index.mdx` (link). Describe only what WP1–WP4 build; mark
  anything unconfirmed "not verified live". The coordinator reconciles these
  pages against the merged code before the PR.

## Integration order

1. WP1–WP5 run in parallel from the contract commit.
2. Merge WP2, then WP3 (switch the page from the mock to `createReplayEngine`
   when a manifest is available), then WP1, then WP4, then WP5 into
   `feat/desktop-call-audio-replay`; resolve conflicts in `ipc.ts`,
   `electron-api.ts`, `index.ts`, `en.json`/`es.json`, `main/index.ts`.
3. `bun run verify`; a manual run (`bun run dev`) to record a short call with
   the switch on and open it in History: both lanes draw, play works, a
   segment click lands within ±20 ms, pause shows a gap, delete audio leaves
   the transcript.
4. One PR against `main`, body per the template (Docs section filled), this
   plan deleted in the PR that ships the last step (or left with a status
   banner if phase 1 ships in more than one PR).

## Acceptance (phase 1, spec)

- A 1 h call opens in < 300 ms (peaks + first 200 segments).
- Clicking any segment plays both tracks from within ±20 ms of its start.
- The two tracks stay within 40 ms of each other for the whole call
  (reference tone test deferred to a later PR; stated as not verified).
- With "Save call audio" off nothing on disk changes and History shows the
  "Audio wasn't saved" state.

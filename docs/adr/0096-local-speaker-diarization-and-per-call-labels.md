# ADR 0096 — Local speaker diarization and per-call speaker labels

- **Status:** accepted by the owner (2026-12-30). The pure speaker domain (`packages/overlay-core/src/speakers.ts`,
  `VoiceId` validation) is implemented; live clustering, offline refinement and the UI are still
  being built on the speaker-diarization stack. Nothing is verified in a real call on macOS.
- **Date:** 2026-12-30
- **Relates to:** [ADR 0024](0024-engines-ship-inside-the-app.md) (runtime binaries staged inside
  the app); [ADR 0025](0025-one-transcription-engine.md) (sherpa-onnx `v1.13.8`);
  [ADR 0073](0073-no-native-popups-in-the-renderer.md) (in-DOM pickers only);
  [ADR 0081](0081-call-audio-two-opus-tracks-opt-in-local.md) (two-track `.mka` audio and
  local-only processing); [ADR 0082](0082-call-recap-structured-with-evidence.md) (recap
  evidence); [ADR 0091](0091-overlay-windows-never-activate-the-app.md) (non-activating overlay
  windows); [ADR 0094](0094-live-captions-re-decode-the-open-segment.md) (provisional live
  captions).
- **Amends:** D6 / N5 in `docs/execution-plan.md` ("channel labelling, not diarisation"): the
  capture channel remains the physical source of truth, and voices inside each channel are now
  separated locally.
- **Applies to:** desktop transcription, live panel, live captions, Ask, Call Replay, Call Recap,
  Digest, `transcript.md` and transcript exports.

## Context

Yui labels speech only by capture channel: the microphone is `me`, system audio is `them`. In a
group call with several remote participants, or an in-person meeting where several people share a
microphone, every voice on that channel collapses into one undifferentiated `Me` or `Them`. Ask
cannot tell who committed to what, Call Replay merges different people into one turn, and recaps
and exports cannot attribute action items or carry the names the person assigns.

The desktop already has the two pieces this builds on: a local Parakeet engine through
sherpa-onnx (ADR 0025) and, when enabled, two-track Opus `.mka` audio saved per call part
(ADR 0081). A `speaker_label` placeholder exists in the Call Replay spec but no data model,
resolution rules or engine were built.

## Decision

1. **Channels stay physical; voices sit inside them.** `SpeechEvent.speaker` stays `"me" | "them"`
   so segment keys (`<t>:<speaker>`), `review.json`, recap evidence, echo filtering and track
   alignment keep working. `SpeechEvent` gains an optional channel-scoped `voiceId?: VoiceId`
   (`"them:1"`, `"them:2"`, `"me:1"`, …) validated at the log boundary and required to carry the
   event's own channel prefix. **`events.jsonl` stays immutable**: once appended, an event is
   never rewritten, and no later stage edits or splits its row.
2. **Mutable speaker state lives in a `sessions/<id>/speakers.json` sidecar**, written atomically
   like `review.json`. It holds four maps and the refinement state: `refined` (Stage B output by
   segment key), `overrides` (manual per-segment reassignment), `merges` (fold one voice into
   another on the same channel) and `labels` (per-voice display names and optional palette slot),
   plus `refinement` (`status`, `coversParts`, `attempts`, `lastError`, `completedAt`,
   `numSpeakersHint`). Effective voice precedence is `overrides` > `refined` > `event.voiceId` >
   channel default, followed by transitive `merges` through a cycle-safe canonicalizer. Every
   surface resolves speakers through one pure module in `packages/overlay-core` so projections
   cannot disagree.
3. **Two-stage local pipeline.** **Stage A** runs live per segment: it extracts a speaker
   embedding in parallel with the transcription decode and assigns `voiceId` through a pure online
   clusterer behind a `SpeakerEmbeddingPort`. It never delays a final: if embedding exceeds its
   soft budget the event is appended without `voiceId`. **Stage B** runs after a call part closes,
   only when audio was saved: it decodes each track to a temporary 16 kHz mono WAV and runs
   `sherpa-onnx-offline-speaker-diarization` over the whole track, aligns spans to speech events,
   matches offline clusters to live clusters so existing user names survive, and writes `refined`
   and `refinement` into the sidecar. Stage A gives live Ask and the panel speaker separation even
   with "Save call audio" off; Stage B sharpens calls that kept their audio. Models (CAM++ and
   Pyannote segmentation, about 29.8 MB combined, SHA-256 pinned) download on demand and a missing
   model, binary or failed run never blocks starting a call, transcribing or answering: it falls
   back to channel-only `Me` / `Them` and records why in `refinement`.
4. **Unknown-voice safety.** When a channel has two or more distinct voices, a segment with no
   valid attribution (no `override`, no `refined`, no `event.voiceId`) resolves to
   `voiceId: null` and renders as plain `Me` / `Them`; it **must never** fall back to `${channel}:1`,
   because that voice may now be a named person. The same guard applies to `resolveVoice`, the
   explicit lookup used by live captions: a missing, invalid or cross-channel `voiceId` returns
   the unknown plain-channel voice, never `:1`. On a channel with zero or one voice, unattributed
   segments keep falling back to `${channel}:1` so legacy sessions and one-to-one calls behave
   exactly as before.
5. **Call-wide stable numbering and zero clutter.** Only channels with more than one voice
   allocate numbers. Unnamed voices are numbered `Speaker 1..N` call-wide in first-appearance
   order with the channel badge (`ME` / `THEM`); a single unnamed voice stays plain `Me` / `Them`.
   Named voices still reserve their slot, so renaming `them:1` to "Ana" keeps `them:2` as
   `Speaker 2` instead of renumbering everyone. Echo-flagged turns are excluded from voice
   discovery and never create or renumber a speaker.
6. **Per-call names, no cross-call voiceprints.** Renaming a voice applies across that call's live
   panel, Ask transcript, Call Replay, Recap, Digest, `transcript.md` and exports. Name suggestions
   read only text names from recent `speakers.json` files in the same Thread and Profile. Speaker
   embeddings and centroids live in memory for one session only and are never persisted or
   matched across calls; there is no biometric voiceprint store.
7. **Live captions attribute speakers read-only.** Provisional captions show their text first, as
   today. After the echo check, a background preview may extract a voice for the last few seconds
   and rebroadcast the caption with a `voiceId`, using the newest text and without restarting its
   expiry timer. Preview matching is strictly read-only against the live clusters: it never spawns
   a cluster, confirms one or updates a centroid, runs only when no final is queued or running,
   and is dropped when stale. A caption without a `voiceId` renders plain `Me` / `Them`, never a
   named `:1` speaker.
8. **Everything speaker-related is in-DOM and local-only.** Rename, merge, reassign and filter
   popovers are drawn inside Yui's windows (ADR 0073), follow hidden-mode cursor rules and never
   activate the app (ADR 0091). Audio never leaves the machine for diarization.

## Alternatives rejected

1. **Offline-only diarization in Call Replay.** Simpler and handles mid-segment speaker turns out
   of the box, but leaves live Ask and the live panel blind to who is speaking during a group
   call, and does nothing when "Save call audio" is off.
2. **Replace `SpeechEvent.speaker` with arbitrary speaker IDs.** Cleaner in isolation, but breaks
   segment keys, `review.json`, recap evidence, echo filtering and track-to-lane mapping.
3. **Store speaker overrides in `review.json`.** Fewer files, but couples automated offline output
   and live-session speaker state to the Replay text-review write path.
4. **Persist cross-call voiceprints.** Would recognize recurring teammates automatically, at the
   cost of biometric storage, consent and deletion obligations and voice-drift management outside
   this scope.
5. **Cloud diarization.** Higher accuracy on overlapped speech, but contradicts ADR 0081's
   local-only commitment for call audio.
6. **Fall back to `${channel}:1` for unattributed segments on every channel.** Preserves one
   legacy rule at the cost of labeling a stranger as the renamed `:1` speaker whenever Stage A
   times out; rejected in favor of plain `Me` / `Them` once a channel is multi-voice.

## Consequences

- Group calls can distinguish `Speaker N` or assigned names live, and sharpen after the call when
  audio was saved; one-to-one calls keep plain `Me` / `Them` with no extra chrome until a second
  voice appears or a name is assigned.
- Stage A assigns one voice per VAD segment and cannot split two speakers inside one segment; Stage
  B corrects only by dominant speaker over the segment unless a later change splits at word
  boundaries.
- The feature adds about 30 MB of pinned ONNX models, an additional staged sherpa-onnx
  diarization binary and short WASM worker passes; the models and binary are not on disk until
  downloaded or staged.
- Default mic and system thresholds are initial values; they must be measured on real Spanish and
  English single- and multi-speaker fixtures before they are treated as final. Nothing here has
  been verified live in a real call, microphone or screen share yet.

## Non-goals

- Cross-call voice recognition or persistent voiceprints.
- Cloud-side diarization.
- Separating simultaneously overlapping speech into two text streams.
- Splitting one `SpeechEvent` row in `events.jsonl` into two events.

## Reopen when

- The owner wants opt-in cross-call voiceprints for recurring threads; that needs its own privacy,
  consent and deletion ADR.
- Benchmarks show live WASM embedding extraction exceeds the post-Parakeet latency budget, which
  would motivate a native helper behind `SpeakerEmbeddingPort`.
- Mid-segment speaker turns without pauses prove frequent enough to justify word-level splitting
  in Replay or a different segmentation rule.
- Live usage shows the unknown-voice rule hides attribution people expected, or a new surface
  cannot represent `voiceId: null` without falling back to `${channel}:1`.

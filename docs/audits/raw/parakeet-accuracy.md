# Parakeet signal and transcript quality — raw audit

Branch `feat/home-v2-design`, read-only audit, 2026-10-17. Scope: noise, accuracy and clarity of the
transcript. Performance, thread counts, supervision and download size are out of scope (sibling audit).

Paths are relative to the repo root. `vad.ts` = `packages/overlay-core/src/vad.ts`, `cap` =
`apps/desktop/src/renderer/src/features/capture/`, `svc` = `apps/desktop/src/main/transcription/transcription-service.ts`.

## 1. How it works today

```
mic:    getUserMedia({audio: true})  (or {deviceId:{exact}})            cap/mic-capture.ts:19-22   (no constraint set)
system: getUserMedia({audio:{mandatory:{chromeMediaSource:"desktop"}}}) cap/system-audio-capture.ts:34-53  (macOS; Windows: getDisplayMedia({audio:true}) :66)
  -> one AudioContext({sampleRate:16000}); Chromium resamples each MediaStreamSource    cap/capture-engine.ts:275
  -> AudioWorklet "pcm-tap": mono = plain average of channels (audio-math.ts:50-60),
     320-sample frames = 20 ms                                         cap/pcm-tap.worklet.ts:22-37, cap/frame-size.ts:13
  -> per-channel energy VAD (RMS only, no model, no gain/filter)       cap/capture-engine.ts:677, vad.ts:101-109
       onset RMS >= 0.016 for 2 frames (40 ms); offset RMS < 0.009; 28 silent frames (560 ms) end a segment;
       pre-roll 250 ms; trailing silence trimmed; max 12 s, forced cut at the quietest 20 ms frame of the last second, no overlap
       (vad.ts:202-213, 253-278, 281-318)
  -> segment = Float32 -> clamp -> int16 PCM, no min-length or min-voiced check   cap/capture-engine.ts:479-508
  -> IPC -> main validates (<= 13 s)                                    svc:251, 1175-1216
  -> int16 -> WAV -> float32, one WebSocket per segment                 svc:1014, sherpa-transcription.ts:25-57, 102-139
  -> sherpa-onnx-offline-websocket-server, greedy, int8, nemo_transducer, no hotwords, no language arg
       args: --tokens/--encoder/--decoder/--joiner/--model-type only    sherpa-process.ts:94-105
  -> drop if mean(ys_log_probs) < -0.3, bracketed tag, or 9 Whisper-era junk phrases   transcript-filter.ts:55-70, 118-136
  -> "me"/"them" from the channel; mic text Dice >= 0.85 vs a "them" turn <= 15 s old (>= 5 words) is flagged `echo`, not deleted
       speech-from-transcription.ts:77-122, echo-filter.ts:30-35, 89-117
  -> t = segment start (pre-roll included), durationMs = closedAt - startedAt   speech-from-transcription.ts:102-108
  -> thread merges same-speaker fragments <= 8 s apart with a single space      thread-view.ts:27, 239-242
Meter: separate AnalyserNode (fft 1024 = 64 ms) on the same context, RMS x 4, polled every 100 ms  cap/level-meter.ts:32-36, capture-engine.ts:48, 1314-1320
```

Net: nothing between the browser stream and the model enhances, normalises, filters or overlaps audio. The only
quality controls are (a) whatever Chromium applies by default to the mic, (b) a fixed-threshold RMS gate, (c) the
post-hoc confidence gate.

## 2. Findings

### F1 — Mic audio processing is whatever Chromium defaults to (AEC, noise suppression, AGC never chosen)

- **Severity:** high
- **Status:** CONFIRMED that nothing is set; effect on WER is HYPOTHESIS (no A/B exists)
- **Where:** `cap/mic-capture.ts:19-22` — `audio: deviceId ? { deviceId: { exact: deviceId } } : true`. A repo-wide grep for
  `echoCancellation|noiseSuppression|autoGainControl|getSettings` finds only `deviceId`/`groupId` reads
  (`capture-engine.ts:585, 709`). No `sampleRate`, `channelCount` or `latency` is requested either.
- **Failure scenario:** with `audio: true` Chromium normally turns all three processors on. (1) Noise suppression is tuned
  for human listeners and can smear consonants and create "musical noise" that an ASR model has not seen, raising
  substitutions on quiet or fast speech. (2) AGC pumps the gain up in pauses, lifting the room noise floor toward the
  fixed 0.009 offset threshold (see F3), so segments stop closing on silence. (3) Chromium's AEC can only cancel audio it
  renders itself; the call app (Zoom, Meet in another browser, Teams) is a different process, so AEC has no reference for
  the speaker bleed that is the real problem (see F6) and can instead clip the user's own voice during double-talk.
  The effective values are never logged, so nobody can say which of these is active on a given machine.
- **Suggested fix:** (a) log `track.getSettings()` and `getCapabilities()` once per rig (`echoCancellation`, `noiseSuppression`,
  `autoGainControl`, `sampleRate`, `channelCount`) next to the existing `capture.*` logs. (b) Make the three constraints
  explicit and A/B them: candidate default = `echoCancellation: true` only when the user is on speakers, `noiseSuppression: false`,
  `autoGainControl: false` (ASR models usually do better on unprocessed audio and the VAD thresholds are absolute), plus an
  80 Hz high-pass `BiquadFilterNode` before the tap because the browser's own high-pass goes away with the processing (F13).
  Measure: record the same scripted read (`tools/stt-bench/fixtures/monologue-script.md`) through each setting with the
  capture dump from F11, then `score.ts` for WER, deletions, names missed and tail words per setting. Do not change the
  default before that comparison exists.

### F2 — System/call audio constraints are implicit and use the legacy `mandatory` form

- **Severity:** medium
- **Status:** HYPOTHESIS (Chromium's behaviour on this path is not documented in the repo; one log line settles it)
- **Where:** `cap/system-audio-capture.ts:34-51` (`audio: { mandatory: { chromeMediaSource: "desktop" } }`); Windows path
  `:66` (`getDisplayMedia({ audio: true, video: true })`).
- **Failure scenario:** the argument for this stream is the opposite of the mic: it is already a clean digital render of the
  remote speaker, so any NS/AGC/AEC applied to it can only hurt (suppression eats low-level remote speech; AGC makes
  the level follow the other app's volume). Desktop/loopback capture in Chromium is expected to bypass the
  WebRTC processing, but that is an assumption, and on the Windows `getDisplayMedia` path the constraint defaults are
  the spec ones (processing on unless the source is a loopback). Also, this is the whole display's system mix, not the call app:
  notification sounds, music or a video playing next to the call all land under "them" with no way to separate them.
- **Suggested fix:** log `getSettings()` for the system track (same as F1). If any processing flag reads `true`, set
  `echoCancellation/noiseSuppression/autoGainControl: false` explicitly (for the `mandatory` form the legacy keys are
  `googEchoCancellation`, `googNoiseSuppression`, `googAutoGainControl`). Measure with a loopback of a known WAV
  (`afplay` of `replay-them.wav` style fixture) and compare the captured samples to the source (level and WER).

### F3 — Segmentation is a fixed-threshold RMS gate with no noise-floor tracking

- **Severity:** high
- **Status:** CONFIRMED (code); how often it bites is HYPOTHESIS (needs real room/system noise)
- **Where:** `vad.ts:101-109` (`onsetRmsThreshold: 0.016`, `offsetRmsThreshold: 0.009`, `silenceFramesToEndSegment: 28`);
  `vad.ts:202` (`isVoice = entry.rms >= config.onsetRmsThreshold`); `vad.ts:250-253` (silence = `rms < offset` for 28 frames).
  The header comment itself says "real-speech validation ... is a gap" (`vad.ts:8-13`) and that 560 ms is "the number
  needing the most real-speech validation" (`vad.ts:87-89`). No real VAD (Silero or other) is wired: `rg -i silero` in source finds only a test string and bench scripts (no runtime use), plus docs and
  the retired Whisper gate (ADR-0016); `docs/.../invented-text.mdx` states the sherpa server has no VAD option.
- **Failure scenario:** (a) A fan, AC, café, or background music on the system channel keeps frame RMS above 0.009
  (-41 dBFS) between words, so the 560 ms of silence never accrues and every segment runs to the 12 s cap (F5): latency
  becomes 12 s, boundaries land mid-sentence, and the segment is mostly noise (more invented words, F4). (b) The reverse:
  a remote speaker at low level or hard-panned stays under 0.016 (-36 dBFS) and no segment ever opens, so their speech is
  missing with no error (nothing reports "audio is arriving but never crosses onset", F10). (c) Absolute thresholds
  combined with changeable browser AGC (F1) move the same room between (a) and (b).
- **Suggested fix:** minimal: an adaptive floor per channel (track a slow-moving minimum of frame RMS over ~2-5 s; onset =
  max(0.016, floor x ~3), offset = max(0.009, floor x ~1.6)). Proper: replace the RMS input with a speech probability
  (Silero v5 as a renderer-side ONNX/WASM model, or in main before the socket). The docs already note the swap is a change of
  one input and two constants (`docs/learning/2026-09-22-audio-pipeline-code-answers.md:41-47`). Measure: `segment.ts` already
  re-cuts a fixture with the real VAD code; add a noisy-room fixture (mix `make-noise-clips.ts` noise under speech at 10/5/0 dB SNR)
  and report segment count, share of segments ended by `max-length`, WER, and tail words, before and after.

### F4 — Noise bursts become segments and are decoded; only the post-hoc confidence gate stops them

- **Severity:** high
- **Status:** CONFIRMED that such segments are created and sent; leak-through rate HYPOTHESIS (drop side not verified live)
- **Where:** `vad.ts:210-213` (a burst of 2 frames >= 0.016 opens a segment) plus 250 ms pre-roll (`vad.ts:107`); no minimum
  voiced duration or minimum segment energy before `submit` (`cap/capture-engine.ts:473-518`); every segment is decoded
  (`svc:1014`). The only filter is `transcript-filter.ts:67-69` (`-0.3`) which the docs admit is "calibrated on twelve clips" of
  Parakeet **v2** (`transcript-filter.ts:30-39`) and "drop side is not verified end-to-end" (`invented-text.mdx`, "What is verified").
- **Failure scenario:** the owner types and knocks during calls (this produced 77 of 116 mic segments as "Thank you." on
  Whisper, `docs/learning/2026-09-22-silero-vad-gate.md:§1`). On Parakeet, 4 of 8 synthetic noise clips still produced a filler
  ("Okay.", "Uh") without a gate (`invented-text.mdx`). A keystroke segment whose mean log-prob is above -0.3 shows as a real
  "Okay." from "me", which the reasoning model reads as agreement. Every such segment also takes a slot in the single FIFO decode queue
  ahead of real speech. The same session note (§4) already saw one-word fragments ("in", "you", "of", "-") that look like the
  segmenter cutting mid-sentence.
- **Suggested fix:** cheap pre-decode guard in the renderer: require >= N voiced frames inside the segment (e.g. >= 6 frames =
  120 ms with RMS >= onset) and a minimum peak-to-mean ratio so impulsive clicks (high crest factor, ~10 ms) are rejected; add
  a spectral flatness / zero-crossing check for keystroke vs voice if it is not enough. Measure with `make-noise-clips.ts` (tail
  words must stay 0) plus the short-answer fixture (`short-answers.md`, 34% of real segments are < 1 s per `invented-text.mdx`)
  to prove no short real answer is lost.

### F5 — The 12 s cut has no overlap or context and was tuned for Whisper latency, not Parakeet accuracy

- **Severity:** medium
- **Status:** CONFIRMED (mechanism); word-split frequency HYPOTHESIS
- **Where:** `vad.ts:281-318` (cut at the quietest 20 ms frame of the last second; `emitted = allFrames.slice(0, quietestIndex + 1)`,
  remainder starts at `quietestIndex + 1`, no shared audio). `vad.ts:109` (`maxSegmentSeconds: 12`). The 12 s was chosen from a
  Whisper latency matrix: "nothing measured here justifies moving off ... 12 s, and the case for 6 s would have to be made on
  segmentation quality against real speech, which this benchmark cannot judge" (`docs/progress.md:3819-3822`). `svc:251` caps
  incoming audio at 13 s. The fix list from ADR-0022 puts the 12 s cap out of scope (`docs/adr/0022-...:125`).
- **Failure scenario:** a 40 s unbroken monologue becomes four independently decoded 12 s pieces cut at "the quietest 20 ms",
  which in continuous speech is often a plosive closure inside a word, not a pause. Each piece loses the neighbouring context,
  the half-word on each side decodes as a different word, and the thread then glues the pieces with a space (`thread-view.ts:240`).
  Parakeet decodes in ~84 ms median (`svc:106-110`), so there is large headroom to feed it more audio per segment.
- **Suggested fix:** two independent options. (1) Raise the cap (e.g. 20-30 s) and let the 560 ms silence rule do most of the cutting;
  accept a longer first-text latency for monologues only. (2) Keep 12 s but on a forced cut prefer a frame that is below the
  _offset_ threshold within the last 2-3 s, and re-submit ~300-500 ms of overlap on the next segment, de-duplicating the overlap words
  in main. Measure: `segment.ts --max-seconds {8,12,20,30}` over the 60 s monologue plus a 40 s continuous read; compare WER and
  count of boundary-word errors (words adjacent to a cut).

### F6 — Speaker-to-mic bleed is detected after the fact, with a threshold the two noisy transcripts rarely reach

- **Severity:** high (on speakers without a headset)
- **Status:** CONFIRMED (mechanism, from the repo's own spec P11 and code); real bleed rate HYPOTHESIS (needs a live recording on laptop speakers)
- **Where:** `echo-filter.ts:30-35` (`similarityThreshold: 0.85`, `minWordCount: 5`, `windowMs: 15_000`),
  `echo-filter.ts:94-96` (turns under 5 words are never flagged), `echo-filter.ts:99-117`; applied to the mic channel only
  (`speech-from-transcription.ts:109-121`). There is no acoustic cross-channel logic anywhere: each channel has its own VAD
  (`cap/capture-engine.ts:562`) and neither reads the other's energy. `docs/specs/2026-10-13-transcription-reliability.md:300-320` (P11)
  lists the fragility: split segments score below 0.85, mic-before-system ordering, out-of-order queue.
- **Failure scenario:** laptop speakers, no headset. The remote person speaks; the mic hears it 15-25 dB quieter but still above the
  0.016 onset, so the mic channel opens a segment and Parakeet transcribes a degraded copy. The remote words appear twice: correctly
  under "them", and garbled under "me". The Dice test is on word multisets: if each transcript has even 10-15% word errors
  (the mic copy is far worse), Dice lands around 0.7-0.8, below 0.85, so the copy is **not** flagged. Short bleed ("yeah, right",
  < 5 words) is never flagged. A flagged turn is kept, shown as a separate muted row, and only hidden from the model, so the
  human-visible transcript is still doubled. Both channels get the same shared clock (`cap/capture-engine.ts:676`), but it is unused for this.
- **Suggested fix:** do it before decode, in the renderer, where both VADs and the common clock live: when a mic segment overlaps (in
  `startedAt..closedAt`) a system segment and the mic RMS is much lower than the system RMS over the overlap (mic < system - ~12 dB), drop
  the mic segment, or at least mark it `likelyBleed` and skip the decode. This also saves a decode. Keep the text-based Dice as a second
  line and lower it to ~0.7 only for segments that already overlap a system segment in time. Measure: play `replay-them.wav` (or a
  FLEURS clip with a known reference) through laptop speakers while recording mic + system (F11); count mic-channel words that match the
  reference, before and after.

### F7 — Segments rejected by the confidence gate disappear without a trace in the transcript

- **Severity:** medium
- **Status:** CONFIRMED
- **Where:** `svc:1060-1066` (`onDropped` only logs `transcription.segmentDropped`); `speech-from-transcription.ts:77-100` returns `null` and
  `svc:1078` appends nothing. Gaps exist for audio that was lost (ADR-0037, `svc:321-324`) but not for audio that was heard and discarded.
  `transcript-filter.ts:30-39` itself says the margin for Spanish is ~4x, not 20x (`invented-text.mdx`: -0.0720 vs -0.0152).
- **Failure scenario:** quiet, accented, or noise-suppressed real speech scores below -0.3 and is dropped. The thread shows nothing, the
  health indicator stays "live", and the reasoning model never hears it. Nobody can tell a dropped answer from a pause.
- **Suggested fix:** count drops per channel in the health state (a low-count "n segments ignored as unclear" detail) and optionally record a
  `gap` event with `reason: "low-confidence"` so the Thread and digest show a hole; keep the text itself out of the log as now. Measure with
  `tools/stt-bench/gate-report.ts` on Spanish and on a noisy-room fixture (false-drop rate vs threshold sweep) as the reliability spec D11
  already requires before touching -0.3.

### F8 — No custom vocabulary or biasing for names and product terms

- **Severity:** medium
- **Status:** CONFIRMED that none is used; feasibility HYPOTHESIS
- **Where:** `sherpa-process.ts:94-105` passes no `--hotwords-file`, `--decoding-method`, `--blank-penalty`; the migration guide lists the owner's
  vocabulary (Tauri, Cloudflare Workers, sherpa-onnx, PostgreSQL, spoken versions) as the thing to score
  (`docs/specs/2026-09-26-parakeet-v3-migration-guide.md:335`) and `tools/stt-bench/score.ts:91` hard-codes only 8 first names.
  I ran `--help` on the installed v1.13.8 server (`~/Library/Application Support/desktop/runtimes/sherpa-onnx/v1.13.8/bin/sherpa-onnx-offline-websocket-server`):
  it accepts `--hotwords-file`, `--hotwords-score`, `--decoding-method=modified_beam_search`, `--max-active-paths`, `--modeling-unit`,
  `--bpe-vocab`, `--blank-penalty`, and `strings` on its library shows the class `OfflineTransducerModifiedBeamSearchNeMoDecoder`.
- **Failure scenario:** "Tauri" -> "tower", "Neon" -> "neon", a teammate's name -> a common word. The profile already knows these terms, but
  the ASR cannot use them, so the downstream model has to guess from a wrong transcript.
- **Suggested fix:** spike first, in `tools/stt-bench/engines.sh` (it hard-codes its flags at lines 54-60; add an `EXTRA_ARGS` passthrough): run
  `--decoding-method=modified_beam_search --hotwords-file=<terms> --hotwords-score=1.5..3 --modeling-unit=bpe --bpe-vocab=<v3 bpe vocab>`
  and see whether the NeMo beam decoder applies hotwords at all (the binary having the class does not prove it). If it does not, fall back to
  a deterministic post-ASR pass in main: fuzzy-match words against the profile's term list (phonetic/edit distance, only replace when the
  distance is small and the term is rare in normal speech) and give the same list to the reasoning prompt as a glossary. Measure with
  "names missed" and a new "terms missed" list from the profile, plus WER to prove no regressions; also check that `modified_beam_search`
  does not change latency materially (sibling audit's territory).

### F9 — No language control, and short segments carry the code-switching risk

- **Severity:** medium
- **Status:** CONFIRMED (by design); error rate HYPOTHESIS (no Spanglish corpus exists, per the docs)
- **Where:** `shared/models/transcription-options.ts:34-43, 83-92` (`detectsLanguage: true`, "exposes no language argument at all");
  `sherpa-transcription.ts:99` (`language: undefined`); `docs/specs/2026-09-26-parakeet-v3-migration-guide.md:305-317` (do not
  claim a language lock). Every segment is language-identified implicitly on its own audio.
- **Failure scenario:** a 0.6 s "sí" or "okay, dale" has too little audio to identify the language; Parakeet v3 may output the
  English phonetic neighbour. Mid-sentence Spanish/English switches that straddle a 560 ms VAD cut are decoded in isolation. The user has
  no way to bias the engine toward the language(s) of the meeting.
- **Suggested fix:** nothing at the engine level (no hint exists in this API). Mitigations: do not cut at short pauses for very short
  segments (merge a < ~700 ms segment into the previous/next one on the same channel within ~1.5 s before decode), and test the
  hotwords path (F8) with language-specific terms. Measure: build a small Spanglish set from the owner's own `own-voice.wav` style reads
  (the migration guide already lists example sentences), score per-segment-length buckets.

### F10 — The user cannot tell "too quiet", "never crosses the VAD", or "clipping"

- **Severity:** medium
- **Status:** CONFIRMED
- **Where:** `cap/level-meter.ts:32-36` (`min(1, RMS x 4)`: the bar saturates at RMS 0.25 = -12 dBFS, before any clipping; VAD onset 0.016 sits at
  bar value 0.064 with no marker), `cap/capture-engine.ts:1314-1320` (a 64 ms analyser window read every 100 ms, so ~36% of audio is never
  sampled and peaks are invisible). Liveness covers only digital silence for the **mic** (`:655-668`, 10 s of exact zeros) and a muted track
  (`:590-597`). The `input-silent` health reason (`overlay-core/src/transcription-health.ts:39`) is therefore "dead", not "too quiet".
  `floatTo16BitPcm` hard-clamps without counting (`audio-math.ts:38`). `rg -i "clip|peak|too quiet"` in `apps/desktop/src` finds nothing relevant.
- **Failure scenario:** the mic is set to 5% input volume or the remote party is quiet: the bar moves a little, the status says "live", and
  no segment ever opens. Or a hot mic clips and distorts every word; the meter reads "full", which looks healthy.
- **Suggested fix:** compute per-channel peak and RMS over the whole 100 ms (accumulate in the tap callback, not a snapshot) and surface two
  states in the existing health/ meter: "level below the speech threshold for > N s while the other channel is active" and "clipped
  > 0.1% of samples in the last 5 s". Re-scale the bar in dBFS with the VAD threshold drawn on it. Measure: unit tests with synthetic
  > quiet/clipped buffers (the repo already tests `level-meter` this way, `cap/level-meter.test.ts`) and one manual pass with the input volume at 5%.

### F11 — Nothing measures the real capture chain: no dump of what the model heard, harness starts after the browser

- **Severity:** high (it blocks proving or rejecting F1-F6)
- **Status:** CONFIRMED
- **Where:** the harness (`tools/stt-bench/segment.ts` -> `run-parakeet.ts` -> `score.ts`, `docs/.../measuring-transcription.mdx`) starts from a clean
  16 kHz WAV, so it skips `getUserMedia` processing, Chromium resampling, bleed, and real room noise. The e2e replay feeds a TTS file
  (`apps/desktop/e2e/transcription-replay.spec.ts`, `replay-fixtures.ts:18-37`) after the same point. `rg -i "dump|writeWav"` over
  `apps/desktop/src` finds no way to save the audio the engine actually received (only the transient `encodeWav16` at `svc:1014`). `engines.sh:54-60`
  hard-codes server flags, so testing hotwords/beam/blank-penalty needs a script edit. `score.ts:91` NAMES list is fixed. The docs say so themselves:
  "A synthetic result is necessary, never sufficient. Real sessions decide." (`measuring-transcription.mdx`).
- **Failure scenario:** a change to constraints, thresholds or the high-pass is shipped on "sounds better", because there is no recorded A/B of real
  mic and system audio plus a reference text.
- **Suggested fix:** (1) a dev-only env flag (like `OVERLAY_REPLAY_WAV_*`) that writes each channel's post-processing 16 kHz stream and each submitted
  segment to a folder as WAV, with the `index.json` format `segment.ts` already emits. (2) Record a fixed matrix once: headset vs speakers, quiet vs
  fan, typing vs not, EN / ES / Spanglish, each reading `monologue-script.md` + `short-answers.md`, with the loopback of a known `them` file.
  (3) Add `EXTRA_ARGS` to `engines.sh` and read the NAMES/terms list from a file. (4) Report WER, deletions, insertions, names/terms missed, tail words
  and "mic words that match the `them` reference" from the same `score.ts`.

### F12 — Fragments are joined as-is: sentence ends and capitals appear mid-thought

- **Severity:** low
- **Status:** HYPOTHESIS (depends on how often Parakeet closes a segment with a period)
- **Where:** `thread-view.ts:239-242` (`text: \`${lastSpeech.text} ${event.text}\``); `svc:1035-1083` does no punctuation/case/number handling.
- **Failure scenario:** a 600 ms thinking pause splits "we should deploy the worker and then ..." into "We should deploy the worker." and "And then
  check the logs.", so the reader sees two sentences. Digits vs words ("14" vs "fourteen") also vary by segment (`measuring-transcription.mdx`, "Numbers are normalized").
- **Suggested fix:** when merging fragments within the same speaker and < ~1.5 s apart, drop the trailing period of the earlier fragment and lowercase
  the first letter of the next when it is not a proper noun/`I`. Display-only; do not change the stored event. Measure by diffing the thread text of the
  monologue fixture against the reference on punctuation-insensitive WER (should not change) and by manual read.

### F13 — Mono downmix by plain average and no high-pass in the app's own chain

- **Severity:** low
- **Status:** HYPOTHESIS
- **Where:** `overlay-core/src/audio-math.ts:50-60` (average of channels), `cap/pcm-tap.worklet.ts:62` (`inputs[0]`); no filter node exists in
  `capture-engine.ts` between the source and the worklet.
- **Failure scenario:** a source panned fully to one side loses 6 dB after averaging and can fall under the 0.016 onset (see F3); out-of-phase stereo
  cancels. With browser NS/AGC off (F1), DC offset and rumble raise frame RMS and cause VAD false positives that the browser's own high-pass used to remove.
- **Suggested fix:** downmix as `max-energy channel` or sqrt(mean of squares)-matched sum instead of plain mean, and add an 80 Hz high-pass
  (`BiquadFilterNode`, `type: "highpass"`) on the mic only when processing is turned off. Measure with panned and rumble fixtures through `segment.ts`.

### F14 — Tight segment edges: pre-roll only, no trailing audio

- **Severity:** low
- **Status:** HYPOTHESIS
- **Where:** `vad.ts:253-261` (all trailing silence frames are trimmed out of the emitted segment), `vad.ts:107` (`preRollMs: 250`).
- **Failure scenario:** a soft final consonant or fading last syllable ("...logs", "...mañana") sits right at the end of the clip, which an offline
  encoder sees as a hard cut; the last word is the usual victim of truncation. The 250 ms front pad does not help this.
- **Suggested fix:** keep ~150-200 ms of the trailing silence in the submitted audio (leave `endedAt` unchanged for timestamps). Measure with
  `segment.ts` (add a `--post-roll-ms` flag) and the tail-word / last-word accuracy of `score.ts`.

### F15 — Docs say nothing is resampled, which is not what happens

- **Severity:** low (documentation)
- **Status:** CONFIRMED
- **Where:** `apps/documentation/src/content/docs/desktop/transcription-pipeline.mdx:20` ("Nothing is resampled anywhere in the app ... the samples that
  reach the model are the samples that were captured") versus `docs/progress.md:3574-3576` (track at 48 kHz, context at 16 kHz, "Web Audio is resampling
  into the context") and `docs/specs/2026-09-04-live-transcription-pipeline-design.md:158`. The resampler is Chromium's, inside the
  `MediaStreamAudioSourceNode`; its filter quality is unmeasured here (no test compares a known sweep before and after).
- **Failure scenario:** someone compares captured vs model audio assuming equality and misattributes a quality loss.
- **Suggested fix:** correct the sentence; to put aliasing to bed, feed a 7 kHz tone and a 10 kHz tone through the context and check the alias level
  (hypothesis: Chromium's sinc resampler is adequate; not tested).

## 3. Improvement opportunities, ranked by expected gain / effort

| #   | Change                                                                                   | Gain                                                                  | Effort                                | Needs                                       |
| --- | ---------------------------------------------------------------------------------------- | --------------------------------------------------------------------- | ------------------------------------- | ------------------------------------------- |
| 1   | F11: dev dump of real capture + recorded matrix + `EXTRA_ARGS` in `engines.sh`           | Enables all other measurements                                        | Small (a day)                         | None                                        |
| 2   | F1/F2: log `getSettings()`, then A/B explicit NS/AGC/AEC off on mic, off on system       | Potentially the largest WER/segmentation gain for zero modelling work | Small                                 | #1                                          |
| 3   | F6: cross-channel bleed gate (mic much quieter than a concurrent system segment -> skip) | Removes the doubled lines on speakers; saves decodes                  | Small-medium                          | #1 recording on speakers                    |
| 4   | F4: minimum voiced duration / crest-factor guard before submit                           | Fewer invented "Okay."/"Uh" and a shorter queue                       | Small                                 | `make-noise-clips.ts`, short-answer fixture |
| 5   | F3: adaptive noise floor per channel (then Silero probability as the VAD input)          | Fixes never-closing and never-opening segments in noisy rooms         | Medium                                | #1 noisy fixtures                           |
| 6   | F5: raise the cap and/or add overlap on the forced cut                                   | Fewer mid-word errors on long speech                                  | Small (cap) / medium (overlap+dedupe) | `segment.ts --max-seconds` sweep            |
| 7   | F8: hotwords spike, else post-ASR glossary correction                                    | Names and product terms, the stated pain                              | Spike small; fallback medium          | #1, terms list                              |
| 8   | F10: dBFS meter with VAD threshold marker, clip and too-quiet states                     | User can self-correct input level                                     | Small-medium                          | None                                        |
| 9   | F7: surface low-confidence drops as a count/gap                                          | Makes lost speech visible                                             | Small                                 | None                                        |
| 10  | F14 trailing pad, F12 display merge, F13 downmix/high-pass, F9 short-segment merge       | Small, each                                                           | Small                                 | #1                                          |

## 4. Verified OK

- Context sample rate is 16 kHz and every frame is exactly 320 samples, with the VAD frame size derived from the same constant:
  `cap/capture-engine.ts:275`, `cap/frame-size.ts:13`, `vad.ts:102`. Real device at 48 kHz was observed resampled into the context
  (`docs/progress.md:3574-3576`).
- The system track is stereo and is downmixed to the same 320-sample frames (`docs/progress.md:3577-3580`; `audio-math.ts:50-60`).
- Mic and system are never mixed: one rig, VAD, sequence counter and clock per channel (`cap/capture-engine.ts:556-576`); "me"/"them" is
  the capture channel (`speech-from-transcription.ts:105`).
- Forced and flush cuts do not duplicate audio: the remainder starts after the cut frame (`vad.ts:297-307`); a flush that consumes everything
  drops its frames from the pre-roll ring (`vad.ts:354-371`); the trailing silence run is trimmed so it is not re-used as the next pre-roll (`vad.ts:260`).
- No empty (zero-frame) segment is emitted (`vad.ts:273`); `validateSegment` rejects wrong rate, odd byte length, sample/duration mismatch and over-long
  audio (`svc:1175-1216`).
- Timestamps come from sample positions on one monotonic context clock per channel, not detection time (`cap/capture-engine.ts:476-492, 676`), and a
  stall shifts the origin rather than mis-stamping later audio (`:627-640`).
- The meter reads the same 16 kHz context signal the tap sees (analyser and worklet both on `ctx`, `capture-engine.ts:552-554`), so the bar is not
  measuring a different signal from the VAD's.
- The decode path is lossless apart from int16 quantisation: float -> clamp -> int16 -> WAV -> float32 (`audio-math.ts:34-42`, `wav.ts`,
  `sherpa-transcription.ts:25-57`); sample rate sent in the header, not a CLI flag (migration guide line 164).
- Confidence is computed over all tokens exactly as the threshold was calibrated, and a non-finite entry voids the mean instead of faking a score
  (`sherpa-transcription.ts:70-78`); absent confidence passes through (`transcript-filter.ts:124-129`).
- Echo logic runs with system turns first when they overlap a queued mic segment (`svc:1161-1170`), and the system and mic queues share the same
  clock for the 1.5 s future tolerance (`echo-filter.ts:34`).
- Measurement tooling exists and re-cuts audio with the shipped VAD code: `tools/stt-bench/segment.ts` (flags `--silence-ms`, `--pre-roll-ms`,
  `--max-seconds`), `score.ts` (WER, names, negations, tail words), `gate-report.ts`, `make-noise-clips.ts`, plus `packages/overlay-core/src/wer.ts`.
  The owner's recording `tools/stt-bench/fixtures/own-voice.wav` exists locally.

## 5. Open questions for the reviewer

1. What do `getSettings()` return today for the mic and for the system track on the owner's Mac (`echoCancellation`, `noiseSuppression`, `autoGainControl`,
   `sampleRate`)? One log line answers F1/F2; I did not run the app.
2. Does the owner normally use speakers or a headset in calls? F6 only matters on speakers; the answer sets its priority.
3. Does the NeMo `modified_beam_search` decoder in sherpa v1.13.8 actually apply `--hotwords-file` for Parakeet v3? The binary lists the flags and contains the
   class, but only a decode with and without hotwords on a known clip can tell. Also: does v3's `tokens.txt` need a `--bpe-vocab` file that is not shipped?
4. Is ScreenCaptureKit's system-audio level independent of the Mac's output volume? If it follows the volume, a user lowering the volume silently drops "them"
   below the 0.016 onset (F3b). Needs a live check at 10%/50%/100% volume.
5. Is Chromium's AEC active on macOS for the mic when the call app is another process? Needs a live recording on speakers with the call playing, with and without
   `echoCancellation`.
6. Is 560 ms silence too short for Latin American Spanish hesitations and technical talk (the silence axis was "under-tested", `docs/progress.md:3826-3830`)? Needs
   a recorded real meeting to look at where sentences were split.
7. What is the share of real owner segments with mean log-prob between -0.3 and -0.1 on v3 (Spanish, quiet, noisy room)? `transcription.segmentScored` is logged for
   every segment (`svc:1047-1056`); a few real sessions would answer whether the -0.3 gate loses speech (F7).
8. Is the int8 checkpoint costing accuracy vs the fp16/fp32 export on the owner's voice? Not testable from the code; it is an accuracy question that belongs to
   the quality audit but the download-size trade sits with the sibling.

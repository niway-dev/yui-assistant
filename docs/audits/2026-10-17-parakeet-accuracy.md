# Audit — Parakeet: noise, accuracy and transcript clarity (2026-10-17)

**Branch** `feat/home-v2-design` · **Head** `9160a77` · **Status of this document:** reviewed
**Method.** A Sonnet subagent read the audio chain and drafted findings
(`raw/parakeet-accuracy.md`); Fable re-read every constant and cited line and confirmed them,
including that echo-flagged turns are excluded from prompts (`bounded-transcript.ts:89`,
`digest.ts:109`). Nothing was recorded or run; the effect of any change on word error rate is
unmeasured by construction (see F11).

## Verdict in one minute

- **Nothing between the browser and the model enhances, normalises, filters or pads the audio.**
  The only quality controls are whatever Chromium applies to the mic by default (never chosen,
  never logged), a fixed-threshold RMS gate, and the post-hoc confidence gate at -0.3 calibrated
  on twelve Parakeet **v2** clips.
- **The biggest lever is measurement, not tuning.** The benchmark harness starts from a clean
  16 kHz WAV, after the browser, so none of the real-world losses (processing flags, bleed, room
  noise, resampling) can be measured today. Build the capture dump and a small recording matrix
  first (F11); every other change is then an A/B instead of a guess.
- Three concrete quality risks, each confirmed in code and unmeasured in effect: the mic opens
  with `audio: true` (F1); segmentation is an absolute RMS gate with no noise-floor tracking and
  no minimum voiced duration (F3/F4); speaker-to-mic bleed is caught only after decode by a Dice
  ≥ 0.85 on ≥ 5 words (F6).
- Cheap wins that need no modelling: log `getSettings()` per track, `--max-utterance-length`,
  a minimum-voiced-duration guard, a trailing pad, a dBFS meter with the VAD threshold drawn on
  it, and a count of dropped segments in the health state.

## How it works today (verified)

```
mic:    getUserMedia({ audio: true | { deviceId: { exact } } })       mic-capture.ts:18-22   (no processing flags)
system: getUserMedia({ audio: { mandatory: { chromeMediaSource: "desktop" } } })  system-audio-capture.ts:34-51 (macOS)
                                                                        getDisplayMedia({ audio: true }) :66 (Windows)
  -> one AudioContext({ sampleRate: 16000 }); Chromium resamples        capture-engine.ts:275
  -> AudioWorklet "pcm-tap": plain channel average, 320-sample / 20 ms frames
  -> per-channel RMS VAD                                                 vad.ts:101-109
       onset RMS >= 0.016 for 2 frames; offset < 0.009; 28 silent frames (560 ms) end a segment;
       pre-roll 250 ms; trailing silence trimmed; max 12 s, cut at the quietest 20 ms of the last second, no overlap
  -> Float32 -> int16 PCM -> IPC (binary) -> main validates <= 13 s      capture-engine.ts:473-518, svc:251
  -> WAV -> one WebSocket per segment -> sherpa-onnx offline server, greedy, int8, no hotwords, no language arg
                                                                        sherpa-process.ts:94-105
  -> drop if mean(ys_log_probs) < -0.3, a bracketed tag, or a junk phrase   transcript-filter.ts:55-70,118-136
  -> "me"/"them" from the channel; a mic turn with Dice >= 0.85 vs a "them" turn <= 15 s old (>= 5 words) is flagged echo
       (kept in the thread as a muted row, excluded from prompts and digest)   echo-filter.ts:30-35,88-100
  -> thread merges same-speaker fragments with a single space            thread-view.ts:239-243
meter: AnalyserNode, RMS x 4 clamped to 1, polled every 100 ms           level-meter.ts:32-36, capture-engine.ts:1314-1320
```

## Findings

| ID      | Severity               | Reviewer verdict                         | Title                                                                                                          |
| ------- | ---------------------- | ---------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| F11     | high (blocks the rest) | confirmed                                | No way to measure the real capture chain                                                                       |
| F1      | high                   | confirmed absence; WER effect hypothesis | Mic processing flags never chosen or logged                                                                    |
| F3      | high                   | confirmed; frequency hypothesis          | Fixed-threshold RMS gate, no noise-floor tracking                                                              |
| F4      | high                   | confirmed creation; leak rate hypothesis | Noise bursts become decoded segments                                                                           |
| F6      | high on speakers       | confirmed mechanism                      | Bleed caught only after decode, threshold rarely reached                                                       |
| F2      | medium                 | hypothesis                               | System-stream constraints implicit, legacy `mandatory` form                                                    |
| F5      | medium                 | confirmed mechanism                      | 12 s cut has no overlap; value chosen for Whisper latency                                                      |
| F7      | medium                 | confirmed                                | Dropped segments leave no trace                                                                                |
| F8      | medium                 | confirmed absence; feasibility unproven  | No vocabulary biasing (binary supports `--hotwords-file`)                                                      |
| F9      | medium                 | by design                                | No language control; short segments carry the code-switch risk                                                 |
| F10     | medium                 | confirmed                                | No "too quiet" / "clipping" signal; meter saturates at -12 dBFS                                                |
| F12–F15 | low                    | as in raw                                | Fragment punctuation, plain-average downmix / no high-pass, no trailing pad, docs claim "nothing is resampled" |

### F11 — Nothing measures the real chain

- **Where:** `tools/stt-bench/segment.ts` → `run-parakeet.ts` → `score.ts` start from a clean
  16 kHz WAV; the e2e replay feeds a TTS file after the same point; no code writes the audio the
  engine received; `tools/stt-bench/engines.sh:54-60` hard-codes server flags; `score.ts` has a
  fixed names list. The docs say it themselves: "a synthetic result is necessary, never
  sufficient" (`measuring-transcription.mdx`).
- **Fix:** (1) a dev-only env flag that writes each channel's post-processing 16 kHz stream and
  each submitted segment as WAV with the `index.json` format `segment.ts` already emits; (2) one
  recorded matrix: headset vs speakers, quiet vs fan, typing vs not, EN / ES / Spanglish, reading
  `monologue-script.md` + `short-answers.md`, with a loopback of a known "them" file; (3)
  `EXTRA_ARGS` in `engines.sh` and a terms list read from a file; (4) report WER, deletions,
  names/terms missed, tail words and "mic words that match the them reference".

### F1 — Mic flags never chosen

- **Where:** `mic-capture.ts:18-22` (`audio: deviceId ? { deviceId: { exact } } : true`); a
  repo-wide grep for `echoCancellation|noiseSuppression|autoGainControl|getSettings` finds no
  use.
- **What may fail:** Chromium's defaults turn all three on. Noise suppression can smear consonants
  for an ASR model; AGC lifts the noise floor toward the fixed 0.009 offset so segments stop
  closing; Chromium's AEC can only cancel audio Chromium itself renders, so it has no reference
  for a Zoom/Meet/Teams process and can clip the user's voice in double-talk.
- **Fix:** log `track.getSettings()` once per rig; then A/B explicit values (candidate:
  `noiseSuppression: false`, `autoGainControl: false`, `echoCancellation` only on speakers, plus
  an 80 Hz high-pass `BiquadFilterNode`) with the F11 dump. Do not change the default before the
  comparison exists.

### F3 / F4 — Segmentation

- **Where:** `vad.ts:101-109` (0.016 / 0.009 / 28 frames), `:202` (onset), `:250-253` (offset);
  a 2-frame burst opens a segment (`:210-213`) with 250 ms pre-roll; no minimum voiced duration
  before `submit` (`capture-engine.ts:473-518`); every segment is decoded; the header comment
  calls 560 ms "the number needing the most real-speech validation". No Silero or other model
  VAD is wired.
- **What fails:** a fan or café keeps RMS above 0.009 between words → segments run to 12 s,
  latency becomes 12 s, boundaries fall mid-sentence. A quiet remote speaker never crosses 0.016 →
  missing with no error. Keystrokes and knocks produce segments that the -0.3 gate is the only
  thing stopping (on Parakeet, 4 of 8 synthetic noise clips still yielded "Okay."/"Uh" without a
  gate, per `invented-text.mdx`).
- **Fix:** minimal: an adaptive floor per channel (slow-moving minimum RMS over 2–5 s; onset =
  max(0.016, floor×3), offset = max(0.009, floor×1.6)) and a pre-decode guard (≥ 6 voiced frames,
  crest-factor check for clicks). Proper: Silero probability as the VAD input. Measure with
  `segment.ts` on a noisy-room fixture and the short-answer fixture (34% of real segments are
  < 1 s; no short real answer may be lost).

### F6 — Bleed on speakers

- **Where:** `echo-filter.ts:30-35` (0.85, 5 words, 15 s window), `:94-96` (short turns never
  flagged); applied to the mic channel only; no acoustic cross-channel logic although both
  channels share one clock (`capture-engine.ts:676`); spec P11 lists the fragility.
- **What fails:** laptop speakers, no headset: the remote words appear under "them" and, garbled,
  under "me". Two noisy transcripts rarely reach Dice 0.85; short bleed is never flagged; a
  flagged row is still visible (muted) to the person.
- **Fix:** before decode, in the renderer: when a mic segment overlaps a system segment in time
  and its RMS is ~12 dB lower, mark it `likelyBleed` and skip the decode (saves a decode too);
  keep Dice as a second line, lowered to ~0.7 only for time-overlapping segments.

### F5 — The 12 s cut

- **Where:** `vad.ts:281-318` (cut at the quietest frame of the last second, no shared audio);
  12 s chosen from a Whisper latency matrix (`docs/progress.md:3819-3822`); Parakeet decodes an
  11 s segment in ~0.4 s (performance audit), so there is headroom.
- **Fix:** raise the cap (20–30 s) and let the silence rule cut, or keep 12 s with a 300–500 ms
  overlap re-submitted and de-duplicated in main. Measure with `segment.ts --max-seconds`.

### F7 / F10 — Observability

- Dropped segments are only logged (`svc:1058-1066`); the thread shows nothing and health stays
  "live". Surface a count ("n segments ignored as unclear") and optionally a `gap` with reason
  `low-confidence`.
- The meter is `min(1, RMS×4)` (`level-meter.ts:32-36`): saturates at -12 dBFS, no clipping
  state, no marker at the VAD onset; liveness covers only exact digital silence. Compute peak and
  RMS over the whole 100 ms in the tap callback; show "below the speech threshold for N s while
  the other channel is active" and "clipped > 0.1% in the last 5 s".

### F8 — Vocabulary biasing

- **Where:** `sherpa-process.ts:94-105` passes no `--hotwords-file`, `--decoding-method`,
  `--blank-penalty`. The bundled v1.13.8 binary's `--help` lists `--hotwords-file`,
  `--hotwords-score`, `--decoding-method=modified_beam_search`, `--modeling-unit`,
  `--bpe-vocab` (re-checked by the reviewer).
- **Fix:** spike in `engines.sh` with `EXTRA_ARGS`: does the NeMo modified-beam-search decoder
  apply hotwords for Parakeet v3, and does v3 need a `--bpe-vocab` file that is not shipped? If
  not, a deterministic post-ASR glossary pass from the profile's terms, and the same list in the
  reasoning prompt. Check latency impact of beam search (performance audit).

### F9 — Language

Parakeet v3 exposes no language hint (`transcription-options.ts:34-43,83-92`,
`sherpa-transcription.ts:99`); each segment is identified on its own audio, so a 0.6 s "sí" or
"okay, dale" can decode as its English neighbour. Mitigation without an engine change: merge a
< ~700 ms segment into its neighbour on the same channel within ~1.5 s before decode; build a small
Spanglish fixture from the owner's reads and score per segment-length bucket.

### F15 — Docs

`transcription-pipeline.mdx:20` says "nothing is resampled anywhere in the app"; Chromium resamples
the 48 kHz device track into the 16 kHz context (`docs/progress.md:3574-3576`). Correct the
sentence in the same PR as any audio change.

## Improvement opportunities, ranked

| #   | Change                                                                                   | Gain                                                | Effort         | Needs                             |
| --- | ---------------------------------------------------------------------------------------- | --------------------------------------------------- | -------------- | --------------------------------- |
| 1   | F11 capture dump + recording matrix + `EXTRA_ARGS`                                       | enables every other measurement                     | ~1 day         | —                                 |
| 2   | F1/F2 log `getSettings()`, then A/B explicit flags                                       | potentially the largest WER gain for zero modelling | small          | #1                                |
| 3   | F6 cross-channel bleed gate before decode                                                | removes doubled lines on speakers; saves decodes    | small–medium   | #1 on speakers                    |
| 4   | F4 minimum voiced duration / crest-factor guard                                          | fewer invented "Okay."/"Uh"                         | small          | noise clips, short-answer fixture |
| 5   | F3 adaptive noise floor, then Silero                                                     | fixes never-closing / never-opening segments        | medium         | noisy fixtures                    |
| 6   | F5 raise the cap and/or overlap on forced cuts                                           | fewer mid-word errors on monologues                 | small / medium | `segment.ts` sweep                |
| 7   | F8 hotwords spike, else glossary pass                                                    | names and product terms                             | spike small    | #1, terms list                    |
| 8   | F10 dBFS meter with marker, clip / too-quiet states                                      | the person can self-correct                         | small–medium   | —                                 |
| 9   | F7 surface dropped-segment count                                                         | lost speech becomes visible                         | small          | —                                 |
| 10  | F14 trailing pad, F12 merge punctuation, F13 downmix / high-pass, F9 short-segment merge | small each                                          | small          | #1                                |

## Open questions for the owner

1. What do `getSettings()` return for the mic and the system track on the owner's Mac? One log
   line answers F1/F2.
2. Speakers or headset in most calls? Sets F6's priority.
3. Does the NeMo beam decoder apply hotwords for Parakeet v3? One decode with and without.
4. Does the system-audio level follow the Mac's output volume? If so, lowering the volume
   silently drops "them" below the onset (F3b). Test at 10/50/100%.
5. Is 560 ms too short for Latin American Spanish hesitations? Needs one recorded real meeting.
6. What share of real segments score between -0.3 and -0.1 on v3? `transcription.segmentScored`
   is logged per segment; a few real sessions answer whether the gate loses speech (F7).

## Not verified

Every effect size in this document. The code paths are confirmed; the word-error-rate impact of
each is unmeasured until F11 exists.

Raw findings and "Verified OK": `raw/parakeet-accuracy.md`.

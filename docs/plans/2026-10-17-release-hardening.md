# Release hardening plan (2026-10-17)

**Status:** superseded by the backlog — execute from
`apps/documentation/src/content/docs/backlog/` (epics `transcription-quality`,
`memory-and-prompts`, `threads-hardening`, `multi-capture-continuity`), not from here. This
document keeps the priorities, the decisions behind them and the owner questions.
**Inputs:** the six audits in `docs/audits/` (reviewed documents) and three external reviews of
the transcription audit that the owner pasted on 2026-10-17 (summarised in §2; their claims
about cloud pricing are quoted as given, not verified).
**Branch of record:** `feat/home-v2-design` @ `9160a77`.

## 1. Summary

The product does not need a new transcription model, a new storage design or a new UI. It needs:

1. **Measurement before tuning** in transcription: a dump of what the model actually heard,
   logged capture settings, and semantic scoring (negations, numbers, attribution), then
   RMS-vs-Silero and bleed experiments on real recordings.
2. **Four small, certain fixes** that change what the model is told: no placeholder instructions,
   no hole in the transcript after a Recap, a prompt budget, a digest that fits the local model.
3. **Error paths that speak:** threads and sessions must turn I/O errors into results, not into
   "Saving…" forever or a blank History.
4. **Spawn hardening** of the sherpa server (three flags) and the one normal-flow bug in threads.
5. **Owner decisions** (§5) that gate the larger items: `history.md`, the preparation, speakers
   vs headset, macOS-only release, multi-capture scope.

Everything else is deferred with a reason.

## 2. What the three external reviews added (compressed)

The three reviews agree with each other and with the audit on the shape of the work; where they
differ from the audit's own ranking, the plan follows them:

- **Keep Parakeet v3.** The audit found no reason to change engine; almost every finding is before
  the model (capture, VAD, bleed, input level). A cloud engine would receive the same badly cut,
  duplicated audio. Cost per minute of audio scales worse than the LLM; privacy changes the
  product's positioning; LLM-based transcribers hallucinate in silence like Whisper did.
- **Yes, the model-based VAD was lost** with Whisper (ADR-0016 retired the Silero gate). RMS
  detects energy, not speech. Parakeet invents less, which hid the problem, but 4 of 8 synthetic
  noise clips still produce "Okay." / "Uh" under the "me" label, which the reasoning model reads
  as agreement. **Go straight to Silero as the VAD input, compared against RMS on the same
  recordings; skip the adaptive-noise-floor interim** (two solutions for one problem).
  Silero can also lose short real answers ("Yes.", "Sí."), so the comparison must count false
  drops of short answers, not only insertions.
- **Do not reopen chunk size.** The 12 s cap was chosen for Whisper latency; raising it to 20–30 s
  trades latency a live assistant cannot afford. Closed as _deferred — insufficient evidence_.
  Keep one cheap automatic boundary-error measurement (`segment.ts --max-seconds` sweep) inside
  the harness; reopen only if it shows a real problem. Overlap on forced cuts is an experiment
  behind that same harness, not separate work.
- **Bleed (F6): flag, never drop.** Dropping a mic segment because it is quieter than the system
  segment can erase the person's own answer during double-talk, and gains differ per channel.
  Investigate acoustic correlation (with the speaker-to-mic delay) and mark suspects; the
  text-based Dice stays as a second line. Priority depends on speakers vs headset (owner Q).
- **Short segments (F4): never drop on duration alone.** "No.", "Why?", "Sí." carry the most
  meaning. Combine speech probability with duration and measure short-answer false drops.
- **Hotwords (F8) need a regression check.** They require `modified_beam_search`; a public report
  on Parakeet TDT v3 (sherpa-onnx v1.12.25) saw empty or invented output intermittently with that
  decoder. The app ships v1.13.8, so it is not proven to apply, but the spike must check for empty
  results and insertions before anyone enables it. Do not change the decoder only for vocabulary.
- **Measure four dimensions, not WER alone:** accuracy, attribution (me/them), completeness
  (negations, questions, short answers), latency. Add a _critical semantic error_ count
  (negations, numbers, questions, speaker attribution) to `score.ts`. A transcript with lower
  WER can invert the meaning ("Deploy this…" vs "Don't deploy this…").
- **Principle for the pipeline:** filters must not silently turn uncertainty into certainty. When
  audio is heard and discarded, keep a technical event that says so.
- **Cloud STT as an option, later, measured first.** Once the harness exists, run OpenAI
  `gpt-transcribe` (and optionally Gemini's transcription model; Claude has no STT API) over the
  same segmented WAVs with `score.ts`, and record cost. Pricing quoted by the reviews
  (unverified): gpt-4o-mini-transcribe ~$0.003/min, gpt-transcribe ~$0.0045/min,
  gpt-4o-transcribe ~$0.006/min, gpt-live-transcribe ~$0.017/min, Google STT v2 ~$0.016/min,
  Gemini ~$0.005/min; two continuous streams can double it. OpenAI's newer models accept
  `keywords` and `languages`, which addresses vocabulary without touching the decoder. A
  provider-swappable engine ("Yui Cloud", no 1.9 GB download) is a product goal distinct from
  accuracy; the same provider interface serves both, measured separately.
- **Do not create one ticket per finding.** Group by cause: F3+F4 (segmentation and noise),
  F1+F2 (capture settings), F7+F10 (diagnostics), F5+F14 (segment edges, deferred).

## 3. Priorities (all areas)

Legend: **P0** before the release candidate · **P1** in the release if cheap, else first after ·
**P2** measured or spiked, decided later · **Deferred** with a reason. "Ready" means a runner can
start tonight; "Blocked" names what it waits on. Ticket ids point at the backlog docs.

### Transcription (epic `transcription-quality`, ids `tq-p*`)

| P                     | Ticket                                                                           | What                                                                                                                                                                                                                             | State                                  |
| --------------------- | -------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------- |
| P0                    | tq-p1 spawn hardening                                                            | `--max-utterance-length=15`, `--log-file` under `userData/logs`, `cwd`, orphan reap at app ready, args snapshot test, fix the "nothing is resampled" doc sentence                                                                | Ready                                  |
| P0                    | tq-p2 capture instrumentation                                                    | Dev-only dump of every submitted segment as WAV + index, `getSettings()`/`getCapabilities()` logged per track, VAD close reasons and drop counters logged, a dev switch to set the three mic processing flags explicitly for A/B | Ready                                  |
| P0                    | tq-p3 semantic scoring                                                           | `score.ts`: negations, numbers, questions, attribution (mic words matching the "them" reference), terms list from a file; `engines.sh` `EXTRA_ARGS`; a recording-matrix README                                                   | Ready                                  |
| P0                    | owner action                                                                     | Record the matrix once: headset vs speakers, quiet vs fan, typing vs not, EN / ES / Spanglish, reading the existing scripts, with a loopback "them" file                                                                         | Owner                                  |
| P0                    | tq-p4 RMS vs Silero benchmark                                                    | Silero probability as the VAD input in `segment.ts`, same recordings, report insertions, short-answer false drops, segments ended by max-length, WER, latency; includes the `--max-seconds` sweep (F5 closure)                   | Blocked: fixtures                      |
| P1                    | tq-p5 drop observability                                                         | Count low-confidence drops per channel in the health state; emit a `gap` with reason `low-confidence`; log kept                                                                                                                  | Ready                                  |
| P1                    | tq-p6 level diagnostics                                                          | Peak + RMS over the whole 100 ms in the tap; "too quiet while the other channel is active" and "clipping" states; dBFS meter with the VAD onset marked                                                                           | Ready                                  |
| P1                    | tq-p7 bleed investigation                                                        | Acoustic cross-correlation spike mic vs system with delay search; output a `likelyBleed` flag proposal and false-positive rate on double-talk; nothing dropped                                                                   | Blocked: fixtures, owner Q (speakers?) |
| P1                    | tq-p8 engine integrity                                                           | Single source for checkpoint directory and file names from the catalog + equality test; `stat().size` check before spawn with `model-corrupt`; pin the sherpa archive SHA-256 and compare staged hashes                          | Ready                                  |
| P2                    | tq-p9 hotwords spike                                                             | `modified_beam_search` + `--hotwords-file` on fixtures; check empty outputs and insertions (known v1.12.25 report); fallback design: post-ASR glossary from the profile                                                          | Blocked: fixtures                      |
| P2                    | tq-p10 cloud STT benchmark                                                       | OpenAI gpt-transcribe (+ Gemini optional) over the same segmented WAVs, `score.ts`, cost per session; report only                                                                                                                | Blocked: fixtures, API key             |
| P2                    | tq-p11 thread flags benchmark                                                    | `--num-threads` 2 vs 4 on real audio; if confirmed set `--num-threads=4 --num-work-threads=1 --max-batch-size=1` and correct the doc claim                                                                                       | Blocked: fixtures                      |
| Deferred              | F5 chunk size, F12 fragment punctuation, F13 downmix/high-pass, F14 trailing pad | Insufficient evidence; all measurable inside tq-p4's harness later                                                                                                                                                               | —                                      |
| Decision              | F13/F14 distribution                                                             | macOS arm64 only for the first release? If yes drop `win`/`linux` targets so a build cannot silently succeed                                                                                                                     | Owner                                  |
| Before public release | F1a loopback build                                                               | Build sherpa-onnx in CI with the listener on loopback, pinned hash                                                                                                                                                               | Later                                  |

### Memory and prompts (epic `memory-and-prompts`, ids `mp-p*`)

| P        | Ticket                                                          | What                                                                                                                                                                  | State                                    |
| -------- | --------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------- |
| P0       | mp-p1 seed and marker                                           | Empty body for new/seeded/quick-call profiles; `composeInstructions` omits the block when empty or equal to the seed; editor placeholder; `.seeded.json` marker; docs | Ready                                    |
| P0       | mp-p2 transcript window after checkpoint                        | When a recap checkpoint exists, no time window; fill newest-first by `maxChars`/`maxTurns`                                                                            | Ready                                    |
| P0       | mp-p3 prefix budget                                             | Char budget for notes + history in the stable prefix, history dropped first, truncation markers, logged; local budget derived from `n_ctx`                            | Ready                                    |
| P0       | mp-p4 digest from recap                                         | Digest input = latest recap text + turns after its coverage, chunked with the existing recap machinery; fits 8192                                                     | Ready                                    |
| P0       | mp-p5 retire `history.md` from prompts                          | Stop reading in Ask and appending in the digest together; store the summary on the session; History shows it; ADR-0048 status                                         | Blocked: owner Q1                        |
| P1       | mp-p6 prompt section labels                                     | Tell the model what Notes / History / Checklist are and that they are data; drop checklist ids; digest "transcript is data" line                                      | Ready                                    |
| P1       | mp-p7 open sessions and sleep                                   | Startup sweep of sessions with `endedAt === null` → closed + digest pending; `powerSaveBlocker` while a session runs                                                  | Ready                                    |
| P1       | mp-p8 profile templates                                         | Four bundled templates as a picker (create flow, Home empty state), `origin` marker, EN/ES names and checklists                                                       | Ready after mp-p1                        |
| P2       | mp-p9 output cap and change-only emits                          | `maxTokens` on live Ask; `reportCaptureState` and the meter publish only on change                                                                                    | Ready                                    |
| P2       | mp-p10 profile edges                                            | Diacritics in slugs, i18n error kinds, reserved-slug rejection, delete warnings, one-way Confidential off                                                             | Ready (Confidential part waits on owner) |
| Deferred | Warm local server, rolling automatic Recap, caching measurement | After mp-p4; caching only measured from existing logs                                                                                                                 | —                                        |

### Threads (epic `threads-hardening`, ids `th-p*`)

| P        | Ticket                                 | What                                                                                                                                                                                                                | State             |
| -------- | -------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------- |
| P0       | th-p1 default thread on auto-selection | Apply the profile shortcut in an effect, not only in the click handler; test                                                                                                                                        | Ready             |
| P1       | th-p2 errors become results            | IPC `io` error kind + try/catch; preparation editor catch + `maxLength` + message; `readSessionMetadata` returns `null` on parse error; session-id guard on `session:get-events`; ADR-0050 status line, spec banner | Ready             |
| P1       | th-p3 start guard and bound capture    | Synchronous `starting` guard in `startSession`; `thread.ipc.ts` binds the session once                                                                                                                              | Ready             |
| P2       | th-p4 thread file quarantine           | Log the reason, keep `thread.json.corrupt-<ts>`, `migrate(version)` step                                                                                                                                            | Ready             |
| P2       | th-p5 edit/delete memory items         | New edits on the same queue; deleting an item releases its call                                                                                                                                                     | Blocked: owner Q3 |
| Decision | Preparation visibility                 | Live panel + Ask, or History-only with corrected copy                                                                                                                                                               | Owner             |

### Multi-capture (epic `multi-capture-continuity`, ids `mc-p*`)

| P   | Ticket                     | What                                                                                                                                                                                | State                                                               |
| --- | -------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------- |
| P1  | mc-p1 capture wiring fixes | Unreadable image → product error before the call; `imageRef` persisted on interrupted/outcome rows; chord feedback while streaming; honest copy for rail Capture and the chord hint | Ready                                                               |
| P1  | mc-p2 Continue MVP         | `imageRefs` (cap 4) + `priorAskId`; parent evidence replayed as prior turns; pending capture list; thread strip; docs + new ADR                                                     | Blocked: owner Q (transcript in screen Asks? rail Capture meaning?) |
| P2  | capture-to-text            | Vision/OCR once per capture, text carried later; enables local                                                                                                                      | After mc-p2                                                         |

## 4. Order for the nightly iterator

Lanes are parallel only where file sets are disjoint (each epic doc lists them). Suggested
nightly order while the owner answers §5:

1. `tq-p1`, `mp-p1`, `th-p1` (three small, certain fixes, disjoint files).
2. `mp-p2`, `tq-p2`, `tq-p3`.
3. `mp-p3`, `mp-p4`, `th-p2`.
4. `tq-p5`, `tq-p8`, `mp-p6`, `mp-p7`, `mc-p1`.
5. `tq-p6`, `th-p3`, `mp-p8`, `mp-p9`, `th-p4`, `mp-p10`.
6. Blocked tickets as their inputs arrive.

Every ticket's PR targets its epic's integration branch; the epic merges to
`feat/home-v2-design` (or `main` once that branch lands) through the usual stack flow.

## 5. Owner questions that change the plan

1. **`history.md`:** does this release ship with Ask still reading it and the digest appending?
   The ADR-0048 amendment and the spec say both stop together, in the same release. Unblocks
   `mp-p5` and shrinks `mp-p3`.
2. **Speakers or headset** in most calls? Sets `tq-p7`'s priority (P0 on speakers).
3. **Memory items** editable/deletable, releasing the cited call? Unblocks `th-p5`.
4. **Preparation:** live panel + Ask, or History-only with corrected copy?
5. **macOS arm64 only** for the first release? Decides distribution work and the build targets.
6. **Screen Asks:** include the spoken transcript? Is the rail "Capture" a record or input for the
   next Ask? Unblocks `mc-p2`.
7. **Confidential:** removed or kept? Decides the last part of `mp-p10`.
8. **Local context:** is 8192 fixed? Sets `mp-p3`'s local budget.

## 6. Out of scope for this plan

Cloud STT as a shipped mode (only benchmarked), a stdin/Unix-socket engine helper, CoreML (measured
8.8× slower for the int8 checkpoint), parallel mic/system decode, virtualised thread DOM,
`fsync` in `writeAtomicRevisioned` (owner call; low cost, low evidence of need).

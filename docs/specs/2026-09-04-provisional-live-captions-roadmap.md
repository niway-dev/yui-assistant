# Post-release ticket: provisional live captions with stable transcript commits

> **Status (2026-12-30): partly built, superseded in design by
> [ADR-0094](../adr/0094-live-captions-re-decode-the-open-segment.md).** Provisional captions exist
> behind a setting that is off by default: the open segment is decoded again and replaced by the
> final. The stable-commit rule below was not built. Current behaviour:
> `apps/documentation/src/content/docs/features/live-captions.mdx`. Not verified live.

> Status: backlog requested by the user, 2026-09-04. Not part of the initial
> live-transcription release. This is a product and engineering handoff, not
> approval to implement or a promise of measured latency.

## Problem and value

Closed-segment transcription leaves the display empty while a person continues
speaking. Visible provisional captions could help users follow unfamiliar
accents, technical terms, and fast conversation while still hearing the speaker.
The aim is earlier comprehension, not automatic decisions from unfinished speech.
Captions can also be wrong and must not be presented as independent confirmation
of the audio.

Dependency: first deliver and measure
[the live pipeline](2026-09-04-live-transcription-pipeline-design.md).
Keep [guided setup](2026-09-04-guided-transcription-setup-roadmap.md) downstream
of pipeline benchmarks and catalog preparation.

## Product behavior

Maintain two states per physical audio channel:

- Provisional caption: replaceable text for the ongoing utterance, visibly labeled
  “Live · may change”. Show an active-speaking indicator. Keep it outside the
  durable event log, answer context, notes, and session digest.
- Committed transcript: text finalized under a tested stability policy. Append
  exactly once to the existing speech-event path. Finalized means no longer
  provisional; it does not guarantee transcription accuracy or a complete thought.

An utterance finalized because of a time limit or an Ask flush may still be
semantically incomplete. Preserve this distinction in answer preparation; never
infer that a speaker has finished a thought merely because a segment was closed.

Display actual recognized words first. A simplified paraphrase is a separate,
later capability: it adds generation latency, can omit qualifications, and must
be explicitly labeled and never replace the original transcript. Cross-language
translation is also separate from same-language transcription.

## Options to evaluate

| Option                                | Mechanism                                                                                                                                                            | Benefit                                                                                                   | Cost                                                                                                                                                                  |
| ------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Shorter closed segments               | Tune silence and maximum length                                                                                                                                      | Smallest extension of the initial pipeline                                                                | Still waits for closure; more boundaries and requests                                                                                                                 |
| Adaptive cut                          | Accept progressively weaker pauses as the open segment grows (e.g. ≥300 ms once ~5 s accumulated) instead of requiring full silence or the maximum-length guillotine | Cuts land on natural phrase boundaries during continuous speech; bounded VAD change, no preview machinery | Still segment-granular; weak-pause accuracy at cut points unmeasured (added 2026-09-16, see [Flit latency analysis](../learning/2026-09-16-flit-latency-analysis.md)) |
| One provisional line per channel      | Periodically decode a recent audio window; replace the line; finalize on closure                                                                                     | Early visible feedback without provisional history                                                        | Repeated inference, stale-result handling, text changes                                                                                                               |
| Stable prefix plus provisional suffix | Compare overlapping hypotheses and commit only agreed prefixes                                                                                                       | Less flicker and earlier stable text during long speech                                                   | Alignment, punctuation changes, rolling-buffer trimming, duplicate prevention                                                                                         |

The simple version still needs a reliable final commit and deduplication strategy.
A model response streamed over the network is not, by itself, streaming audio
recognition. Repeated window decoding is the approach to prototype with the
existing Whisper engine; replacing the engine with a streaming-native recognizer
would require a separate compatibility and model evaluation.

## Proposed implementation boundaries

1. Maintain a bounded rolling audio buffer per channel and a monotonic audio
   position. Prototype a 1–2 second preview cadence and 4–8 second recent window;
   these are experiment settings, not shipping targets.
2. Associate each request and result with session identity, channel, utterance
   identity, audio range, and revision. Discard old sessions and superseded results.
3. Keep at most one pending preview per channel; replace it with the newest
   snapshot instead of growing a preview queue. Do not starve either channel.
4. Prioritize committed-transcript work and Ask preparation over previews.
   One expensive preview already running can still delay them: measure this;
   aborting a client request must not be assumed to stop server-side inference.
5. Reuse one engine initially. A second model process could reduce contention but
   duplicates model memory; do not assume it is affordable.
6. Use a replaceable presentation store/event for previews. Do not append every
   hypothesis as a permanent speech event or pass it to reasoning.
7. Finalize at pauses or a tested stable-prefix boundary, reconcile overlapping
   text, emit a single committed result for each finalized range, and clear the
   corresponding preview. Handle finalization that races with a pending preview.
8. Disable or reduce preview frequency when backlog rises. Preserve final
   transcription and show the current mode rather than accumulating stale captions.
9. Retain the initial pipeline's channel labeling, echo policy, session isolation,
   navigation/minimization behavior, and shutdown guarantees.

Word alignment must distinguish overlap from genuine repetition (for example
“I, I think…”). Word-boundary cuts, revised negations, punctuation, names, and
numbers need explicit cases. Agreement between hypotheses is a stability signal,
not proof of truth. Provisional echo suppression must not erase genuine speech.

## Ask synchronization: recommendation for the initial pipeline

Recommend a maximum 3-second preparation deadline, subject to measurement.
This is an upper bound, not a fixed pause on every Ask, and not the time budget
for the language model's answer.

Use a finite cutoff rather than waiting for a continuously replenished queue:
request a flush from the capture owner, receive an acknowledgment identifying
the final submitted sequence for each active channel (including the no-audio
case), then wait only for work through that cutoff to finish or fail. The single
deadline includes acknowledgment and processing. Future audio continues normally
and must not extend the deadline. Include both queued and in-flight work.

On timeout, build from committed context available at that point, with a visible
notice about pending context. Cancellation/session close aborts the wait. Never
silently feed provisional captions as confirmed context or silently revise an
already-started answer when more transcription arrives.

Tests: empty queue, absent flush reply, continuous speech, slow inference,
both channels, dropped/failed segments, repeated Ask, session close/reopen,
and a result that arrives immediately after the deadline.

## Single-instance recommendation for the initial pipeline

Recommend Electron's requestSingleInstanceLock before creating windows, capture
resources or runtime children. If not acquired, exit the duplicate instance.
Define second-instance handling for the existing window consistent with overlay
visibility behavior. Verify no duplicate capture/runtime is created, and keep
development/test data directories isolated when parallel test instances are needed.
This is a small lifecycle task, not literally a one-line implementation and test.
It does not replace orphan cleanup after a crash.

## Measurement plan and sweet spot

Use three complementary measurements:

- Offline throughput: how quickly the engine processes supplied audio.
- Paced dual-channel replay: whether the pipeline keeps up with real arrival
  times, including pauses, overlap, and Ask.
- Built-app playback and real meetings: actual audio worklet, inter-process
  communication, rendering, tab changes and minimization.

Start by comparing the closed-segment baseline using silence thresholds of
350/560/750 milliseconds and maximum durations of 4/6/12 seconds. The current
baseline is 560 milliseconds and 12 seconds. Evaluate promising settings first,
then add preview configurations rather than exhaustively testing every combination.

Measure:

- First-word-to-first-visible-caption delay.
- Last-word-to-committed-text delay.
- Revision frequency and how much displayed text changes.
- Word error rate against a human reference, plus meaning-changing mistakes:
  negations, conditions, names, numbers, and technical vocabulary.
- Queue age, queue growth, dropped work and preview replacement count.
- Processor utilization, resident memory, memory pressure, and sustained operation
  alongside the meeting app and optional local reasoning.
- Ask preparation time and the frequency of answers with pending context.

Report typical and tail latency (median and 95th percentile), not only averages.
The proposed 1–2 second post-utterance display target is an experiment goal, not
a measured guarantee. Evaluate accents and noisy/quiet microphones with matching
reference transcripts; do not generalize quality from nationality or one speaker.

Choose the fastest acceptable configuration that preserves meaning and does not
build a sustained backlog. A fast isolated request is insufficient. If two
channels together submit 2 jobs/second and each takes 0.6 seconds on a serialized
engine, demand is 1.2 compute seconds per elapsed second: backlog grows.
Repeated overlapping previews add work even when audio duration is unchanged.

## Acceptance criteria before release of this feature

- Users can distinguish provisional text, committed text, and ongoing speech.
- Preview text never enters durable history or reasoning context.
- Final text appears once; revisions cannot resurrect completed previews.
- Session/channel/revision isolation holds under out-of-order completion.
- Final transcription remains reliable when previews are overloaded or disabled.
- Quality, latency and resource comparisons are recorded against the initial
  pipeline with the same hardware, models, audio and settings.
- Test sentences include late qualifications and negations, repeated words,
  technical vocabulary, interruptions, and prolonged speech.
- Simplification and translation remain separate labeled features.
- No audio recordings are committed with the measurements.

## Sources and glossary

Product reasoning and the distinction between documented Google streaming behavior
and undisclosed Meet internals are preserved in
[Google Meet captions reference](../learning/google-meet-captions-and-product-reasoning.md).

- [whisper.cpp streaming example](https://github.com/ggml-org/whisper.cpp/blob/master/examples/stream/README.md): repeated decoding over audio windows.
- [Turning Whisper into Real-Time Transcription System](https://aclanthology.org/2023.ijcnlp-demo.3/): local agreement and adaptive latency as a research reference, not a performance promise for this app.
- [Electron single-instance lifecycle](https://www.electronjs.org/docs/latest/api/app#apprequestsingleinstancelockadditionaldata).

MVP: minimum viable product. VAD: voice activity detection.
IPC: inter-process communication. WER: word error rate.
CPU: central processing unit. RAM: random-access memory.
UI: user interface. P95: 95th percentile.

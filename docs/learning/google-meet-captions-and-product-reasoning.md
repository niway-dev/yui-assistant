# Google Meet captions: reference and product reasoning

> Learning record, 2026-09-04. Sources checked on this date. No implementation
> changes or claims of matching Google Meet latency. Companion to
> [the post-release captions ticket](../specs/2026-09-04-provisional-live-captions-roadmap.md).

## What is established

Google Meet documents live captions and separately translated captions.
Translated captions expose meeting-language and target-language settings.
These user-facing features do not disclose the exact current model, decoding
policy, buffer duration, or backend deployment.

Google Cloud Speech-to-Text documents a bidirectional streaming interface:
audio continues arriving while interim recognition results are returned.
Interim results may change; final results close a portion of the recognition.
Its stability measure concerns whether an interim hypothesis will change,
not whether its words are correct. This is a documented Google speech product
and an architectural reference; it is not proof that Meet uses that public
interface or identical settings.

## How to explain the mechanism

A continuous recognizer can propose text before the utterance ends, revise it
with more audio, and finalize portions. The display can retain stable text and
replace a provisional suffix. This explains the class of experience the user
observes in Meet without asserting undocumented Meet internals.

Our initial Whisper design instead submits closed segments and receives their
transcriptions. Our later preview experiment repeatedly decodes overlapping
recent audio and owns reconciliation, scheduling and finalization. A recognizer
with a native streaming contract is another future candidate. Neither cloud
deployment nor a fast network alone explains early captions.

Do not infer Meet's exact latency or optimal settings from public API examples.
Compare observed user experience with paced audio, recording first-visible delay,
finalization delay, revisions and errors under comparable conditions.

## Preserved chain of product reasoning

1. Separate continuous speech recognition from on-demand answers.
2. Let users describe meeting language and resource/accuracy priorities;
   resolve those preferences through a curated catalog.
3. Implement audio-to-bubble flow before catalog/setup, and derive recommendations
   from its benchmark rather than presumed model size or language specialization.
4. Recognize that waiting for a full segment can hinder following long speech.
5. Treat early captions as comprehension support for accents and unfamiliar terms.
   They are another representation of the same audio, not independent verification.
6. Separate provisional display from committed history and answer context.
7. Keep transcript stability distinct from semantic completion: a committed
   fragment can still lack a condition spoken afterward.
8. Bound Ask preparation around an explicit audio cutoff, provisionally three
   seconds maximum. Future incoming audio does not extend that wait.
9. Schedule provisional captions after the initial release, starting with one
   replaceable line per channel; consider stable-prefix confirmation later.
10. Keep simplification and cross-language translation separately labeled.
    The architecture currently proposed covers transcription and caption state;
    translation still requires a provider, timing and persistence design.
11. Use Meet as a reference for comprehension and perceived immediacy, not as an
    assumption that our local Whisper deployment will have identical behavior.

## Comparison

| Concern            | Documented Google Cloud streaming contract | Initial local pipeline             | Post-release local previews                             |
| ------------------ | ------------------------------------------ | ---------------------------------- | ------------------------------------------------------- |
| Input              | Audio sent over an ongoing stream          | Closed speech segments             | Overlapping recent audio windows                        |
| Early output       | Interim results during capture             | None before segment closure        | Replaceable hypotheses before closure                   |
| Finality           | Service marks final results                | App commits processed segment      | App reconciles previews and commits final ranges        |
| Stability          | Service can expose stability               | Not applicable to previews         | Must be inferred/tested; not accuracy                   |
| App responsibility | Render and respect result semantics        | Queue, filter, persist and display | Also revisions, overlap, stale results and load control |

## Sources and abbreviations

- [Google Meet translated captions](https://support.google.com/meet/answer/10964115?hl=en).
- [Google Meet live captions](https://support.google.com/meet/answer/9300310).
- [Google Cloud speech recognition contracts](https://docs.cloud.google.com/speech-to-text/docs/v1/speech-to-text-requests).
- [whisper.cpp streaming example](https://github.com/ggml-org/whisper.cpp/blob/master/examples/stream/README.md).

API: application programming interface. MVP: minimum viable product.
Streaming: incremental input/output while capture continues.
Interim: provisional and revisable. Final: no further revision for that result,
not a guarantee of correctness or a completed thought.

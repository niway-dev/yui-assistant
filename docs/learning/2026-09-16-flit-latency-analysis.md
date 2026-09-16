# Flit latency analysis — what a 0.7 s dictation app does and does not teach this product

> Status: analysis and direction, 2026-09-16. Nothing in this document is
> implemented by the branch that adds it, and no new benchmark was run for it —
> every number about this product is quoted from measurements already recorded
> in `docs/progress.md` ("Phase 11 — Plan 1") and
> `../specs/2026-09-04-live-transcription-pipeline-design.md` §10. Flit's own
> figures were taken from its marketing site and were **not** independently
> verified.

## Why this exists

Flit (flit.fyi) is a macOS dictation app advertising ~0.7 s from key release to
formatted text, built on streaming recognition (NVIDIA Parakeet TDT via
FluidAudio/CoreML) plus a local formatting model. The question examined here:
which of its techniques transfer to this product, which do not, and what the
comparison reveals about our own latency. The short answer: the capture side of
our pipeline already matches Flit's checklist; the gap is not the model or the
plumbing but _when_ we decide a segment is finished — and the fix for the case
that actually feels slow was already specified in
[the provisional live captions roadmap](../specs/2026-09-04-provisional-live-captions-roadmap.md)
before Flit entered the picture.

## Dictation and live conversation are different problems

Flit receives an explicit end-of-input signal: the user releases the key. This
product has no such signal — it must _decide_ when an utterance ended (the
VAD's job), handle two simultaneous channels, and keep an event log sound
enough for Ask's cutoff guarantees. Flit's 0.7 s is therefore not a comparable
target; what does transfer is its central premise: **perceived latency must not
grow with how long the person has been speaking**, because recognition should
keep pace with the voice.

## What our pipeline already does right (verified against the code)

- 16 kHz mono capture at the source: `AudioContext` at 16 kHz, an
  `AudioWorklet` emitting 20 ms mono frames, buffers transferred in memory,
  no disk writes, no resampling step at close.
- Local whisper.cpp with Metal, one warm child per session with a real
  readiness gate, no Python or cloud hop on the STT path.
- Only final text is rendered; no partials are inserted and rewritten.
- Transcripts are never post-processed by an LLM — the failure mode Flit's
  deterministic-rules stage exists to avoid, we simply do not have.
- The Ask payload already separates a cache-friendly stable prefix from a
  volatile suffix.

## Three latency shapes, not one

The spec's §10 table already models this; the Flit comparison sharpened it.

1. **Short utterance, then a pause.** Wait = 560 ms silence confirmation +
   queue + inference. Measured (synthetic speech, M4 Pro, VAD-close to
   event-appended): 1.60 s median on `large-v3-turbo`, 0.29 s on `small.en`.
   Perceived wait after stopping: ~2.16 s vs ~0.85 s — a ~2.5× experience
   improvement from the model swap (not "5.5×"; that ratio describes only the
   inference leg).
2. **Continuous speech.** Nothing is visible until the 12 s maximum-segment
   cut. The spec's own table shows the model swap barely moves this case
   (~12.2 s vs ~10.9 s to first text during a 10 s monologue). **A faster
   model does not fix this shape.** Only earlier cuts or provisional
   hypotheses do. This is the case that makes Flit feel instant and this
   product not.
3. **Ask.** Pending-audio flush + settle barrier + preparation + provider
   time-to-first-token. The barrier is a correctness mechanism — it waits for
   the audio containing the final question — and no client caching removes
   that dependency. Preparation costs (fresh Gemini client per Ask, key
   decrypt, file reads) are plausibly small next to the flush and provider
   TTFT; they should be measured before being prioritized.

A related correction: whisper-server's ~8 s startup is the cold-on-disk case.
With the model in the OS page cache, `/health` answered in 0.76–1.28 s
(`small.en`: 0.26–0.52 s), so pre-spawning at app launch buys little beyond
the first session after a reboot.

## Verified: what "streaming" actually means in the tools available to us

Checked against the official sherpa-onnx pretrained-model catalog
(k2-fsa.github.io, 2026-09-16):

- **Parakeet TDT v3 is offline-only in sherpa-onnx** — it sits in the
  non-streaming NeMo transducer section. "sherpa-onnx has Parakeet" does not
  mean incremental recognition with state.
- sherpa-onnx's genuinely streaming families are Zipformer, Conformer, LSTM
  and Paraformer transducers, covering English, Chinese, Korean and French.
  **No streaming model covers Spanish.** For this product's language targets,
  a streaming-native engine swap is blocked today, not merely unproven.
- Any future streaming decision must name: the concrete model, its languages,
  its actual streaming mode, and measured dual-channel performance on our
  hardware. A Swift/FluidAudio sidecar is not disqualified by "another
  process" — whisper-server is already a child process; its cost is measured
  against its benefit like anything else.

Streaming transducers trade accuracy for immediacy: they decide without the
rest of the sentence, so names, numbers and late qualifications suffer most,
and every streaming UI shows provisional words that get revised. That is the
structural price of immediacy, not an implementation defect.

## The direction this settles: streaming is a presentation layer, never truth

The two-layer model the provisional-captions roadmap already specifies is
reaffirmed as the direction, with the invariant stated bluntly:

- **Provisional layer** — replaceable text for the open utterance, renderer
  presentation state only. Never persisted, never in an Ask payload, never in
  the event log.
- **Confirmed layer** — on VAD close, Whisper transcribes the whole segment
  with full context and the result becomes today's immutable `speech` event,
  unchanged.

Everything downstream — event log, Ask cutoff and barrier, echo policy, recap,
persistence — consumes only confirmed events, exactly as it does now. This is
what lets the product gain "text while they speak" without touching the
correctness guarantees, and it works with the existing Whisper engine in
Spanish today (the roadmap's repeated-window decoding option). A
streaming-native engine would only change _how_ the provisional layer is
generated, if one with Spanish ever becomes available.

## Shrinking the no-text gap: the option this analysis adds

The roadmap's options table lists shorter closed segments and provisional
previews. This analysis adds a middle option, **adaptive cut**: as the open
segment grows past roughly 4–6 s, accept progressively weaker pauses as cut
points (for example, ≥300 ms once 5 s have accumulated) instead of requiring
the full 560 ms or waiting for the 12 s guillotine. Cuts land on natural
phrase boundaries during continuous speech, so text appears every few
sentences rather than every 12 s, without touching the short-utterance case.
It is a bounded `vad.ts` change, testable on the same fixtures as the
threshold sweep. It is now recorded in that roadmap's options table alongside
the others.

What is explicitly _not_ the lever for this gap: lowering the 560 ms silence
hangover. That speeds only the short-utterance shape and its cost is splitting
human thinking-pauses mid-sentence — and the benchmark's silence axis was
under-tested (synthetic speech has unnaturally clean pauses), so that risk is
unmeasured.

## Agreed experiment order

Decisions here organize experiments; none of them commits an implementation.

1. **Instrument the full experience at runtime.** First-visible-text,
   speech-end to confirmed text, Ask to first chunk; broken down by close /
   queue / inference / render; median and p95. The STT leg currently has no
   runtime timing at all — segments carry `startedAt`/`closedAt`/`emittedAt`
   and nothing compares them.
2. **Build a reusable real-human fixture set** — English and Spanish, names,
   numbers, negations, both channels. Every measured figure so far comes from
   synthesized `say` speech and is an upper bound on an unrealistically easy
   input.
3. **Evaluate model and segmentation together** on that fixture: the spec's
   standing 560 ms × 6 s hypothesis, the adaptive cut, and `small.en`/`small`
   against `large-v3-turbo` — checking accuracy at the cut points and queue
   behavior, because the existing sweep warns that shorter segments raise p95.
4. **Prototype the provisional layer** (repeated-window decoding per the
   roadmap) only if the product wants text-while-speaking, with acceptance
   criteria written first.
5. **Size startup and Ask pre-warm work by what step 1 measures** — not
   before.

The product decision that orders all of it: which experience matters most —
text while they speak, fast confirmation after they stop, or a faster Ask?
They are three different investments, and "feels like it hears instantly"
points at the first one.

## Sources

- [Flit](https://flit.fyi) — marketing claims, unverified.
- [sherpa-onnx pretrained models](https://k2-fsa.github.io/sherpa/onnx/pretrained_models/index.html)
  — checked 2026-09-16 for the streaming/offline placement of Parakeet and
  streaming language coverage.
- `docs/progress.md`, "Phase 11 — Plan 1: live transcription pipeline" — every
  latency and startup figure quoted here.
- [Live transcription pipeline design §10](../specs/2026-09-04-live-transcription-pipeline-design.md)
  — the latency model and segmentation sweep.
- [Provisional live captions roadmap](../specs/2026-09-04-provisional-live-captions-roadmap.md)
  — the two-layer design this analysis reaffirms.

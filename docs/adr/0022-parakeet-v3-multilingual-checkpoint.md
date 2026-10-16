# ADR 0022 — Parakeet ships the v3 multilingual checkpoint

- **Status:** accepted by the product owner (2026-09-26, "solo es usar parakeet
  para todos los lenguajes"); implemented on `wip/ci-pipeline-followups`.
- **Date:** 2026-09-26
- **Amended by:** ADR-0025 (decision 4, "Whisper stays for now", is overtaken)
- **Amends:** ADR-0017, which chose the Parakeet engine on the v2 checkpoint.

## Context

ADR-0017 kept both local engines because Parakeet won on accuracy, latency,
memory and disk, and lost on the one thing that could not be worked around: v2
hears English only. It named that as the reason Whisper stays.

NVIDIA's `parakeet-tdt-0.6b-v3` removes that limit — 25 languages including
Spanish, same 600M-parameter architecture, same 16 kHz mono input,
punctuation and capitalization, CC BY 4.0. k2-fsa publishes an INT8 ONNX export
(`sherpa-onnx-nemo-parakeet-tdt-0.6b-v3-int8`) with the same four files and the
same `nemo_transducer` model type the app already launches, on the sherpa-onnx
v1.13.8 sidecar it already pins.

A locale setting cannot add Spanish to v2's weights, and the four files are one
unit: a v3 encoder with v2's tokenizer decodes to noise.

## Decision

The Parakeet engine installs and runs **v3**, not v2.

1. The model directory is named after the checkpoint
   (`models/parakeet/parakeet-tdt-0.6b-v3-int8/`). v3 installs _beside_ v2
   rather than over it, so an interrupted migration cannot mix the two.
2. The catalog states the 25 language tags, not `["*"]`. "All languages" would
   be a claim the model card does not make, and Japanese speech would come back
   as confident nonsense in one of the 25.
3. **Language is the engine's to detect, not the app's to set.** The Parakeet
   transducer exposes no language argument at all. Home's spoken-language row
   reads "Automatic" for it and says so, instead of showing the English lock
   (`TRANSCRIPTION_LANGUAGE`) that only Whisper is actually told.
4. **Whisper stays for now.** v3 was adopted for coverage, and the evidence
   arrived the same day — see "Measured" below. It changes the reasons, not this
   decision: v3 ships, and removing Whisper is ADR-0017's call, not this one's.

## Alternatives rejected

- **Keep v2 and route Spanish to Whisper.** What the app does today; it means
  two resident engines for one conversation that switches language mid-sentence,
  which is the owner's actual case.
- **Replace Whisper with v3 now.** No paired benchmark exists. v3's Spanish
  quality on the owner's voice, accent and technical vocabulary is unmeasured,
  and 25 languages is not 99.
- **Declare `languages: ["*"]`.** Simpler in the UI, and false.
- **Add a forced-language setting for Parakeet.** The runtime has nothing to
  send it. A preference the engine ignores is worse than no preference.

## Measured (2026-09-26, same day)

Full record: `docs/learning/2026-09-26-parakeet-v3-vs-whisper.md`. Three engines,
identical segments, one session, on an Apple M4 Pro.

| Corpus                             | Whisper turbo | Parakeet v2 | Parakeet v3 |
| ---------------------------------- | ------------- | ----------- | ----------- |
| LibriSpeech, English (5,996 words) | 3.75%         | **1.85%**   | 2.45%       |
| FLEURS, English (paired, 6,779)    | not run       | **6.00%**   | 9.22%       |
| FLEURS, Spanish (paired, 7,889)    | 6.91%         | 82.18%      | **4.54%**   |

Three findings, in the order they matter:

1. **v3 beats Whisper in both languages**, at about a third of the latency. The
   Spanish number is the one this ADR was taken on faith for, and it holds:
   4.54% against 6.91%.
2. **v3 regresses on English against v2**, on two independent corpora — 0.60 pp
   and 3.22 pp — and lost two whole utterances on LibriSpeech that v2
   transcribed. **This trips this ADR's own reopen condition below**, and it is
   recorded rather than explained away.
3. **The rejected alternative is now disproved, not merely doubted.** v2 on
   Spanish is 82.18% WER and returns confident half-Spanish, not an error, so
   routing English to v2 would corrupt any Spanish spoken in an English-declared
   session — and the engine is fixed for the session's lifetime (ADR-0017).

**Why v3 still ships despite (2):** the only alternative that recovers v2's
English is routing, which (3) disproves for an owner who code-switches
mid-sentence. Against Whisper — the engine actually being replaced — v3 wins
everywhere measured. The 0.60 pp is a real cost, accepted with its number
written down.

**Caveat that limits (1):** the Whisper runs had no Silero gate (weights absent
on this machine; `engines.sh` reported `vad=1` while omitting `--vad`, fixed in
this change). Whisper's 182 Spanish insertions against v3's 39 are where a gate
would plausibly help, so 6.91% is its ungated number.

## What was verified

The bundle was installed and driven through the app's own `startSherpaServer`
and `createSherpaTranscription` on an Apple M4 Pro: sidecar ready in 932 ms, English
reference clip 141 ms, Spanish 181 ms, both transcribed exactly with accents and
punctuation, clean teardown. `"lang"` was empty in both replies, confirming the
engine reports no language.

That is a smoke test of the wiring and the tokenizer. It is **not** evidence
about accent, crosstalk, Spanglish or technical vocabulary, and it measures two
clips of clear studio speech.

## Consequences

- A machine with v2 installed must re-run
  `apps/desktop/scripts/setup-local-sherpa.sh`. Until it does, Home shows
  Parakeet as not installed — the honest state, since the v3 directory is empty.
  The v2 directory is left on disk for the operator to delete.
- Disk goes from 631 MB to 640 MB of weights. Negligible; the archive download
  is not.
- The benchmark in `docs/learning/2026-09-22-streaming-stt-spike.md` and the
  table in `apps/documentation/.../transcription-engines.mdx` are now **v2
  measurements of a checkpoint the app no longer installs.** Both say so; the
  numbers were not copied onto v3.
- ADR-0017's checksum gap is unchanged and still open: this download pins a
  revision, not a hash of each file.

## Non-goals

- Promoting Parakeet to the Spanish or mixed-language default.
- Any benchmark, corpus or WER gate. Nothing here measures v3.
- Removing Whisper, the `TRANSCRIPTION_LANGUAGE` lock, or the Home language row.
- Language detection metadata on a transcript. The engine reports none, so the
  app records none rather than copying the preference in as if it were detected.
- Touching VAD, the 12 s segment cap, the PCM→WAV→float round-trip, or the
  one-connection-per-segment transport.

## Reopen when

**Partly triggered already, on the day this was written.**

- _"If v3 matches Whisper on Spanish, Whisper's reason to stay resident
  disappears."_ — It beats it, 4.54% to 6.91%. ADR-0017's two-engine decision is
  now the one to revisit, with two caveats first: Whisper's number was measured
  without its Silero gate, and it covers 99 languages against Parakeet's 25.
- _"If v3 regresses on English against v2, the checkpoint choice itself
  reopens."_ — It does, on two corpora. Reopened and decided the same day: v3
  ships anyway, because the only fix is routing and routing is disproved above.
  Revisit if a v4 lands, or if a measurement on the owner's own voice makes the
  English gap larger than FLEURS suggests.

Still open, and what would move either decision: the owner's own voice,
Spanglish, and meeting audio with crosstalk. None of it exists as a fixture yet,
and no free code-switching corpus exists to substitute for it.

## Amendment (2026-10-16): "Whisper stays for now" is gone

Decision 4 deferred removing Whisper. ADR-0025 made that call, so Parakeet v3 is
the only engine. The v3 decision itself holds (catalog:
`apps/desktop/src/shared/models/parakeet-catalog.json`). The benchmark table above
is the historical comparison, not a description of current code.

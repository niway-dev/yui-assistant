# Parakeet v3 against v2 and Whisper, in English and Spanish

**Date:** 2026-09-26 · **Machine:** MacBook Pro (Mac16,8), Apple M4 Pro, 24 GB,
macOS 27.0 · **Branch:** `feat/parakeet-v3-multilingual-stt`

## Why

ADR-0022 moved the Parakeet engine from the English-only v2 checkpoint to v3,
which covers 25 languages, and recorded honestly that it was adopted **for
coverage, not on evidence**. Two questions were left open, and both decide
product behaviour:

1. Does v3 regress on English against the checkpoint it replaced?
2. Does v3 beat Whisper on Spanish — the reason it was adopted at all?

## Conditions

All three engines ran on this machine, in one session, on identical segments,
serially. Pinned identities rather than version names, because a directory name
is not identity (`engines.sh` pointed at v2 for hours after the app moved to v3):

|                | Identity                                                              |
| -------------- | --------------------------------------------------------------------- |
| sherpa-onnx    | `v1.13.8`, server binary `7fa4ef0fb56a3c74…`                          |
| whisper-server | `v1.9.2`, binary `281c0661c58670da…`, `large-v3-turbo`, `-t 4`, Metal |
| Parakeet v3    | encoder `acfc2b4456377e15…`, `nemo_transducer`, 4 work threads, CPU   |
| Parakeet v2    | revision `1ab93235…`, same server, same flags                         |

Corpora, with the digest that identifies them (`manifest.json`):

| Corpus                             | Segments | Reference words | `corpusDigest`      |
| ---------------------------------- | -------- | --------------- | ------------------- |
| LibriSpeech `test-clean`, stride 8 | 300      | 5,996           | `98090680f23838c9…` |
| FLEURS `en_us` test, paired        | 300      | 6,779           | `aa978222f5c1300d…` |
| FLEURS `es_419` test, paired       | 300      | 7,889           | `f80aa549549ef09d…` |

FLEURS is **parallel**: the two sets hold the same 300 sentence ids, so English
and Spanish differ by language and not by content. `es_419` is Latin American
Spanish. Both were verified against the publisher's own SHA-256 (Hugging Face's
git-LFS oids) before use.

## Results

| Corpus                   | Whisper turbo | Parakeet v2 | Parakeet v3 |
| ------------------------ | ------------- | ----------- | ----------- |
| **LibriSpeech, English** | 3.75%         | **1.85%**   | 2.45%       |
| **FLEURS, English**      | not run       | **6.00%**   | 9.22%       |
| **FLEURS, Spanish**      | 6.91%         | 82.18%      | **4.54%**   |

Errors and latency:

| Corpus / engine       | Sub  | Del  | Ins     | p50     | p95     | Empty |
| --------------------- | ---- | ---- | ------- | ------- | ------- | ----- |
| LibriSpeech · Whisper | 147  | 37   | 41      | 1154 ms | 1279 ms | 0     |
| LibriSpeech · v2      | 84   | 16   | 11      | 200 ms  | 586 ms  | 0     |
| LibriSpeech · v3      | 106  | 27   | 14      | 226 ms  | 718 ms  | **2** |
| FLEURS en · v2        | 277  | 78   | 52      | 324 ms  | 594 ms  | 0     |
| FLEURS en · v3        | 426  | 84   | 115     | 330 ms  | 599 ms  | 0     |
| FLEURS es · Whisper   | 321  | 42   | **182** | 1278 ms | 1478 ms | 0     |
| FLEURS es · v2        | 4383 | 2050 | 50      | 405 ms  | 683 ms  | 11    |
| FLEURS es · v3        | 245  | 74   | 39      | 394 ms  | 658 ms  | 0     |

## What this settles

**Whisper loses on both languages, and by more than a rounding error.** v3 beats
it 2.45% to 3.75% on English and 4.54% to 6.91% on Spanish, at roughly a third
of the latency. Its reason to stay resident is no longer accuracy.

**v3 regresses on English against v2, confirmed on two independent corpora** —
0.60 pp on LibriSpeech and 3.22 pp on FLEURS, worse on the harder set. This
trips ADR-0022's own reopen condition. v3 also returned two _empty_ results on
LibriSpeech where v2 transcribed correctly ("DIRECTION", "SHE GATHERED UP HER
REINS"): a lost utterance, not a misheard word, and there is no bad text to
notice afterwards.

**Routing English to v2 is dead.** v2 on Spanish is 82.18% WER, and it does not
fail with an error — it produces confident half-Spanish:

> ref: _El elemento del determinismo cultural se encontraba muy presente en el romanticismo…_
> v2: _The elemento del determinismo cultural determinism contramo y present in romantímo…_

The engine is fixed when a session starts (ADR-0017), so a session routed to v2
because it was declared English turns any Spanish spoken inside it into that.
For an owner who code-switches mid-sentence, the 0.60 pp English gain buys a
much larger loss.

**v3 hears Spanish better than English.** 4.54% against 9.22% on the same 300
translated sentences. That is not a multilingual model paying for coverage with
its native language; on this corpus Spanish is its stronger language.

## What this does not settle

- **The Whisper runs had no neural speech gate.** The Silero weights are not
  installed on this machine, and `engines.sh` printed `vad=1` while starting
  whisper-server without `--vad` — fixed to fail loudly in this change. Whisper's
  **182 insertions** on Spanish, against v3's 39, are exactly where a gate would
  plausibly help, so 6.91% should be read as its ungated number. Closing that
  gap would need the gate installed and the Spanish run repeated.
- **25 languages against 99.** Nothing here measures a language outside
  Parakeet's 25, where it would return plausible text rather than an error.
- **No Spanglish, no meeting audio.** FLEURS is read prose by volunteers, one
  speaker at a time. No free code-switching corpus exists, and that is the
  owner's real case.
- **FLEURS English Whisper was deliberately not run.** LibriSpeech already
  answered English with 5,996 reference words, and the run costs six minutes of
  saturated CPU for a number that changes no decision.
- **The 2026-09-22 spike's numbers are not comparable in detail.** It ran v2
  through the `sherpa-onnx-node` addon — a path the app cannot use at all, since
  it throws inside Electron. Measured here, transport is worth ~0.12 pp (v2:
  1.73% addon, 1.85% websocket), and the missing gate plausibly explains
  Whisper's 3.60% → 3.75%.

## Reproducing this

```sh
tools/stt-bench/fetch-corpus.sh librispeech
tools/stt-bench/fetch-corpus.sh fleurs es_419
tools/stt-bench/fetch-corpus.sh fleurs en_us
bun tools/stt-bench/prepare-fleurs.ts es_419 .stt-bench/fleurs-es --limit 300 --pair-with en_us
bun tools/stt-bench/environment.ts            # what it ran on
bun tools/stt-bench/manifest.ts .stt-bench/fleurs-es   # that it is the same audio
```

About 30 minutes and 1 GB of downloads for the full matrix, most of it Whisper.
`--limit 100` costs a third; every gap found here is larger than 0.6 pp and
would have been visible at that size.

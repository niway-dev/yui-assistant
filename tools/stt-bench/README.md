# `stt-bench` — measuring transcription engines

Development tooling, kept because the questions it answers keep coming back:
is a new engine better, is a threshold worth changing, did a release make
transcription worse. It is not part of the app, the build, or CI — `bun run
verify` lints and formats these files and runs nothing in them.

Everything here reads the app's **installed** runtimes and weights under
`userData` and starts its own throwaway servers on spare ports. It never
writes into that directory, and never touches a running session.

## What a run costs

Measured on an Apple M4 Pro (24 GB), 300 segments per corpus, engines run
serially:

| Step                            | Wall clock   | Notes                                               |
| ------------------------------- | ------------ | --------------------------------------------------- |
| `fetch-corpus.sh librispeech`   | ~1 min       | 336 MB, once — cached and hash-checked after that   |
| `fetch-corpus.sh fleurs es_419` | ~2 min       | 582 MB                                              |
| `prepare-*.ts --limit 300`      | ~1 min       | ffmpeg per clip                                     |
| Parakeet, 300 segments          | **~1.5 min** | CPU only, all cores busy                            |
| Whisper, 300 segments           | **~6 min**   | Metal, and it pins the machine — the fans will spin |

So a full three-engine, two-language comparison is roughly **30 minutes and
about 1 GB of downloads**, most of it Whisper. That is why the numbers live in
`docs/learning/` with a `corpusDigest` beside them: this is not a suite anybody
runs on a whim, and re-running it to answer "what was that number again?" is the
waste this directory exists to prevent.

**Cut the sample before cutting the rigour.** `--limit 100` costs a third and
still separates engines that differ by more than a point; the 2026-09-26
measurement found gaps of 0.6 to 78 pp, none of which needed 300 clips to see.
Use 300 when a difference is small enough to argue about.

Prefer the cheap arms when the question allows it:

- **A language question** needs Parakeet only if the other engine's number for
  that language already exists. Do not re-run Whisper to confirm a number you
  have.
- **A hallucination question** needs `make-noise-clips.ts` — 8 clips, seconds,
  no download.
- **A latency question** needs a warm engine and a handful of clips, not a WER
  corpus.

## Reproducibility: what is stored and what is rebuilt

Audio is never committed, and it does not need to be — but a measurement has to
be _checkable_, not merely repeatable. Three classes, three answers:

| Class                   | Example               | Rebuilt from                      | Committed                                                                     |
| ----------------------- | --------------------- | --------------------------------- | ----------------------------------------------------------------------------- |
| Public corpus           | LibriSpeech, FLEURS   | its publisher, at a pinned hash   | the hash, the selection, `manifest.json`                                      |
| Deterministic synthetic | `make-noise-clips.ts` | a seed                            | the seed, `manifest.json`                                                     |
| The owner's own voice   | `own-voice.wav`       | **nothing — it is irreplaceable** | its reference and SHA-256; the audio itself belongs in private object storage |

So a full run is: `fetch-corpus.sh` (verified download) → `prepare-*.ts`
(writes `manifest.json` with a `corpusDigest`) → `environment.ts` (what it ran
on) → runners → `score.ts`. Quote the `corpusDigest` and the environment beside
any number that lands in an ADR: two machines printing the same digest measured
the same audio, and without the model hashes a difference between two runs
cannot be attributed.

This exists because it was missing. The 2026-09-22 spike recorded Whisper at
3.60% WER and the same configuration measured 3.75% four days later, with
nothing in the record able to explain the gap. In the same week `engines.sh`
still pointed at the v2 checkpoint after the app moved to v3, so a run would
have reported old weights under the new name.

## The shape of a measurement

Every tool speaks two file formats, so any fixture works with any engine:

- **A segments directory** — `NNN.wav` files plus `index.json`. Produced by
  `segment.ts` (a recording cut the way the app cuts it),
  `prepare-librispeech.ts` (a public corpus) or `make-noise-clips.ts`
  (synthetic non-speech).
- **A results file** — one JSON line per segment: `{engine, file, startMs,
durationMs, elapsedMs, text, …}`. Produced by the runners, consumed by
  `score.ts`.

Cutting a recording the way the app cuts it is the point. A whole-file
benchmark measures something the product never does and hides both the
per-segment wait a person feels and the text an engine invents from a
noise-only segment.

## Tools

| File                     | What it does                                                                                                                                                        |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --- |
| `fetch-corpus.sh`        | Downloads a public corpus and verifies it against a pinned SHA-256. Every measurement starts here.                                                                  |
| `manifest.ts`            | Fingerprints a prepared corpus (`manifest.json`, one `corpusDigest`), so a rebuild can be proved identical rather than assumed.                                     |
| `environment.ts`         | Records the machine, tool versions and **model file hashes** a run was taken on.                                                                                    |
| `prepare-fleurs.ts`      | Turns a FLEURS language into a segments directory; `--pair-with` selects the same sentences in two languages.                                                       |
| `engines.sh`             | Starts/stops throwaway `whisper-server` and sherpa-onnx servers on spare ports. `--parakeet-model-dir` compares two checkpoints in one session.                     |     |
| `segment.ts`             | Cuts a WAV into segments with the app's own VAD; `--silence-ms`, `--pre-roll-ms`, `--max-seconds` explore other cuts.                                               |
| `make-noise-clips.ts`    | Writes deterministic silence/noise/typing/knock clips — the hallucination fixtures.                                                                                 |
| `prepare-librispeech.ts` | Turns LibriSpeech into a segments directory with an exact reference.                                                                                                |
| `run-whisper.ts`         | Posts each segment to whisper-server, with the app's own request shape.                                                                                             |
| `run-parakeet.ts`        | Sends each segment to the sherpa-onnx websocket server (**preferred**: no extra dependency, and it is the path the app would use).                                  |
| `run-parakeet.cjs`       | The same through the `sherpa-onnx-node` addon, for decode cost without a socket. Needs `npm i sherpa-onnx-node` in a scratch directory; cannot run inside Electron. |
| `sherpa-ws-client.ts`    | The websocket wire format, shared by the runner and the probe.                                                                                                      |
| `provisional-probe.ts`   | Re-decodes an open segment every N ms: what a provisional "grey" caption layer would cost, deliver and revise.                                                      |
| `score.ts`               | WER (the app's own `wordErrorRate`), proper nouns, negations, latency percentiles, and words invented over a silent tail.                                           |
| `prepare-hf.ts`          | Turns a slice of a public Hugging Face speech dataset (MLS Spanish, Common Voice Spanish) into a segments directory, through the datasets-server `/rows` API.       |
| `gate-report.ts`         | Measures the `low-token-confidence` gate on real speech: false drops, the score distribution and its margin above -0.3, a threshold sweep, and a noise arm.         |

## Recipes

### Is engine B better than engine A, on my own voice?

```sh
# 1. Record one take of fixtures/monologue-script.md + short-answers.md, then:
ffmpeg -i recording.mov -vn -ac 1 -ar 16000 -c:a pcm_s16le tools/stt-bench/fixtures/own-voice.wav

# 2. Cut it the way the app would
bun tools/stt-bench/segment.ts tools/stt-bench/fixtures/own-voice.wav .stt-bench/own

# 3. Run both engines over the same segments
tools/stt-bench/engines.sh start whisper
bun tools/stt-bench/run-whisper.ts .stt-bench/own --port 18095 > .stt-bench/own-whisper.jsonl
tools/stt-bench/engines.sh start parakeet
bun tools/stt-bench/run-parakeet.ts .stt-bench/own > .stt-bench/own-parakeet.jsonl
tools/stt-bench/engines.sh stop all

# 4. Score them (--tail-from marks where the recording stops containing speech)
for f in whisper parakeet; do
  bun tools/stt-bench/score.ts .stt-bench/own-$f.jsonl \
    tools/stt-bench/fixtures/reference.txt --tail-from 182000
done
```

A reading of your own voice always carries misreads, which count against both
engines equally but hide small differences. For a clean comparison, use
LibriSpeech as well.

### Is it better on someone else's voice, with an exact reference?

```sh
tools/stt-bench/fetch-corpus.sh librispeech
bun tools/stt-bench/prepare-librispeech.ts .stt-bench/LibriSpeech/test-clean .stt-bench/libri --limit 300
# then the same runners, scored against .stt-bench/libri/reference.txt
```

### Does it hear Spanish as well as it hears English?

FLEURS is parallel — the same sentence ids are the same sentences in every
language — so `--pair-with` builds two corpora that differ by language and not
by content. `es_419` is Latin American Spanish.

```sh
tools/stt-bench/fetch-corpus.sh fleurs es_419
tools/stt-bench/fetch-corpus.sh fleurs en_us
bun tools/stt-bench/prepare-fleurs.ts es_419 .stt-bench/fleurs-es --limit 300 --pair-with en_us
bun tools/stt-bench/prepare-fleurs.ts en_us .stt-bench/fleurs-en --limit 300 --pair-with es_419

# Two checkpoints at once, and Whisper told the right language — with
# `--language en` a Spanish run measures translation, not transcription.
tools/stt-bench/engines.sh start parakeet --port 18200
tools/stt-bench/engines.sh start parakeet --port 18201 --parakeet-model-dir parakeet-tdt-0.6b-v2-int8
bun tools/stt-bench/run-whisper.ts .stt-bench/fleurs-es --language es > .stt-bench/fleurs-es-whisper.jsonl
```

### Is the confidence gate dropping real Spanish speech?

The gate drops any segment whose mean token log-prob is below -0.3
(`transcript-filter.ts`). That number came from twelve English clips
(ADR-0023), and the 2026-10-13 transcription reliability spec (D11) forbids
moving it until it is measured on Spanish. Every segment of a speech corpus
is real speech, so every drop on one is a false drop; the noise clips are the
other side of the trade-off. Three public Spanish corpora, all permissively
licensed:

| Corpus                   | How                                                                     | Licence   |
| ------------------------ | ----------------------------------------------------------------------- | --------- |
| FLEURS `es_419`          | `fetch-corpus.sh fleurs es_419` + `prepare-fleurs.ts` (archive pinned)  | CC-BY-4.0 |
| Multilingual LibriSpeech | `prepare-hf.ts mls-es` (read audiobooks, long utterances)               | CC-BY-4.0 |
| Common Voice 17 `es`     | `prepare-hf.ts common-voice-es` — gated: accept its terms, set HF_TOKEN | CC0-1.0   |

```sh
# 1. Corpora (audio stays under .stt-bench/, never committed)
tools/stt-bench/fetch-corpus.sh fleurs es_419
bun tools/stt-bench/prepare-fleurs.ts es_419 .stt-bench/gate-fleurs-es --limit 200
bun tools/stt-bench/prepare-hf.ts mls-es .stt-bench/gate-mls-es --limit 200
HF_TOKEN=hf_… bun tools/stt-bench/prepare-hf.ts common-voice-es .stt-bench/gate-cv-es --limit 200
bun tools/stt-bench/make-noise-clips.ts .stt-bench/noise

# 2. One Parakeet server, every corpus through it
tools/stt-bench/engines.sh start parakeet
for c in gate-fleurs-es gate-mls-es gate-cv-es noise; do
  bun tools/stt-bench/run-parakeet.ts .stt-bench/$c > .stt-bench/$c-parakeet.jsonl
done
tools/stt-bench/engines.sh stop all

# 3. The report, per corpus, with the noise arm beside it
for c in gate-fleurs-es gate-mls-es gate-cv-es; do
  bun tools/stt-bench/gate-report.ts .stt-bench/$c-parakeet.jsonl .stt-bench/$c/reference.txt \
    --noise .stt-bench/noise-parakeet.jsonl
done
```

Read three numbers: the **false-drop rate** at -0.3, the **margin** of the 5th
percentile of real speech above -0.3, and, in the sweep, the threshold where
real speech starts being dropped against the one where noise stops being
caught. `--json` prints everything, including the dropped files and their WER.
If dropped segments transcribe about as well as kept ones, the gate is eating
real words.

Quote each corpus's `corpusDigest`, the `revisions` that `prepare-hf.ts`
records, and `environment.ts` beside any number. Change the threshold, or make
it per channel, only through an ADR-0023 amendment that cites such a run.

Limits, deliberately stated: none of these corpora is call audio, Spanglish,
speakers-versus-headphones echo or the owner's microphone. A small
owner-recorded set stays a later, optional step. MLS utterances run longer
than the app's 12 s cut, so their scores are per utterance; cut them with
`segment.ts` first when that matters.

### Does it invent words from noise?

```sh
bun tools/stt-bench/make-noise-clips.ts .stt-bench/noise
# Every word any engine produces here is invented. Whisper's control arm:
tools/stt-bench/engines.sh start whisper --no-vad
```

### What would live captions cost?

```sh
tools/stt-bench/engines.sh start parakeet
bun tools/stt-bench/provisional-probe.ts .stt-bench/own --every-ms 400
```

### Does the reasoning model slow transcription down?

Start `llama-server` as `apps/desktop/scripts/bench/README.md` documents, keep
a generation loop running against it, and repeat any recipe above. The
difference between the two runs is the contention.

## Fixtures

`fixtures/` holds the scripts that were read aloud and the reference
transcript they produce. **Audio is never committed** — see
`fixtures/README.md` for what to record and how to convert it.

## Results so far

`docs/learning/2026-09-22-streaming-stt-spike.md` (engine comparison, the
provisional layer, cut thresholds) and
`docs/learning/2026-09-22-silero-vad-gate.md` (the VAD gate).

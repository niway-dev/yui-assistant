# `stt-bench` — measuring transcription engines

Development tooling, kept because the questions it answers keep coming back:
is a new engine better, is a threshold worth changing, did a release make
transcription worse. It is not part of the app, the build, or CI — `bun run
verify` lints and formats these files and runs nothing in them.

Everything here reads the app's **installed** runtimes and weights under
`userData` and starts its own throwaway servers on spare ports. It never
writes into that directory, and never touches a running session.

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
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `engines.sh`             | Starts/stops throwaway `whisper-server` and sherpa-onnx servers on spare ports.                                                                                     |
| `segment.ts`             | Cuts a WAV into segments with the app's own VAD; `--silence-ms`, `--pre-roll-ms`, `--max-seconds` explore other cuts.                                               |
| `make-noise-clips.ts`    | Writes deterministic silence/noise/typing/knock clips — the hallucination fixtures.                                                                                 |
| `prepare-librispeech.ts` | Turns LibriSpeech into a segments directory with an exact reference.                                                                                                |
| `run-whisper.ts`         | Posts each segment to whisper-server, with the app's own request shape.                                                                                             |
| `run-parakeet.ts`        | Sends each segment to the sherpa-onnx websocket server (**preferred**: no extra dependency, and it is the path the app would use).                                  |
| `run-parakeet.cjs`       | The same through the `sherpa-onnx-node` addon, for decode cost without a socket. Needs `npm i sherpa-onnx-node` in a scratch directory; cannot run inside Electron. |
| `sherpa-ws-client.ts`    | The websocket wire format, shared by the runner and the probe.                                                                                                      |
| `provisional-probe.ts`   | Re-decodes an open segment every N ms: what a provisional "grey" caption layer would cost, deliver and revise.                                                      |
| `score.ts`               | WER (the app's own `wordErrorRate`), proper nouns, negations, latency percentiles, and words invented over a silent tail.                                           |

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
curl -O https://www.openslr.org/resources/12/test-clean.tar.gz && tar xzf test-clean.tar.gz
bun tools/stt-bench/prepare-librispeech.ts LibriSpeech/test-clean .stt-bench/libri --limit 300
# then the same runners, scored against .stt-bench/libri/reference.txt
```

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

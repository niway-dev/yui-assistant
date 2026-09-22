# Spike: Parakeet vs Whisper for the transcription engine

Throwaway code. Nothing here ships, nothing here is wired into the app, and no
dependency of this directory is installed into the monorepo. What survives is
the measurement note: `docs/learning/2026-09-22-streaming-stt-spike.md`.

The question: the app transcribes with whisper.cpp `large-v3-turbo`. Should it
keep doing that? Whisper decodes token by token with a language-model head,
which is why it invents text from noise and why each segment costs what it
costs. Parakeet TDT 0.6B v2 is a transducer, aligned to audio frames.

## Pieces

- `segment.ts` — cuts a fixture into the exact segments the app would send,
  using the app's own `DEFAULT_VAD_CONFIG`. Writes `NNN.wav` + `index.json`.
- `run-whisper.ts` — posts each segment to a standalone `whisper-server`, with
  the app's own request shape. The control arm.
- `run-parakeet.cjs` — decodes each segment with sherpa-onnx's Node binding.
- `score.ts` — WER against the reference (reusing the app's `wordErrorRate`),
  proper nouns, negations, latency percentiles, and invented words in the
  typing-only tail.
- `fixtures/` — the scripts that were read aloud and the reference transcript.
  Audio is never committed; `fixtures/README.md` has the ffmpeg commands.

## LibriSpeech

`prepare-librispeech.ts` turns `test-clean` into the same segment layout, with
its own `reference.txt`:

```sh
curl -O https://www.openslr.org/resources/12/test-clean.tar.gz
tar xzf test-clean.tar.gz
bun spikes/streaming-stt/prepare-librispeech.ts \
  LibriSpeech/test-clean /tmp/libri-segments --limit 300
```

## Trying Parakeet inside the app

The prototype engine lives in `apps/desktop/src/main/transcription/`
(`sherpa-process.ts`, `sherpa-transcription.ts`, `stt-engine-override.ts`) and
is off unless asked for:

```sh
bash apps/desktop/scripts/setup-local-sherpa.sh   # runtime + weights, once
cd apps/desktop && INVISIBLE_STT_ENGINE=parakeet bun run dev
```

**From `apps/desktop`, not the repository root.** The root's `dev:desktop`
goes through Turbo, which runs in strict environment mode and drops any
variable a task does not declare — the app would start on whisper-server while
looking like it honoured the switch. `apps/desktop`'s own `dev` script calls
`electron-vite` directly, so the variable survives.

Confirm which engine actually started, in
`~/Library/Application Support/desktop/logs/desktop-<date>.jsonl`:

```
{"event":"transcription.ready","fields":{"model":"large-v3-turbo","vad":true}}   <- whisper
{"event":"transcription.ready","fields":{"model":"large-v3-turbo","vad":false}}  <- parakeet
```

Without the variable the app runs whisper-server exactly as before.

## Reproducing

Dependencies go in a scratch directory, never in the repo:

```sh
SPIKE=/tmp/parakeet-spike && mkdir -p "$SPIKE" && cd "$SPIKE"
npm init -y && npm install sherpa-onnx-node

# Parakeet TDT 0.6B v2, int8 (633 MB)
mkdir -p model-int8 && cd model-int8
REV=1ab9323565ddb038682214b292f588070a538ce2
for f in encoder.int8.onnx decoder.int8.onnx joiner.int8.onnx tokens.txt; do
  curl -L --fail -O "https://huggingface.co/csukuangfj/sherpa-onnx-nemo-parakeet-tdt-0.6b-v2-int8/resolve/$REV/$f"
done
```

Then, from the repository root, with a `whisper-server` started by hand on a
spare port as `apps/desktop/scripts/bench/README.md` documents:

```sh
bun spikes/streaming-stt/segment.ts spikes/streaming-stt/fixtures/own-voice.wav /tmp/segments
bun spikes/streaming-stt/run-whisper.ts /tmp/segments --port 18095 > /tmp/whisper.jsonl
SHERPA_MODULE=$SPIKE/node_modules/sherpa-onnx-node PARAKEET_MODEL=$SPIKE/model-int8 \
  node spikes/streaming-stt/run-parakeet.cjs /tmp/segments > /tmp/parakeet.jsonl
for f in whisper parakeet; do
  bun spikes/streaming-stt/score.ts /tmp/$f.jsonl \
    spikes/streaming-stt/fixtures/reference.txt --tail-from 182000
done
```

`--tail-from` marks where the fixture stops containing speech, so the score can
count invented words over the typing-only tail separately.

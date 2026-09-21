# Transcription and reasoning benchmark scripts

Dev-only, stdlib-only Python scripts used to produce the measurements in
[`docs/learning/2026-09-21-transcription-quality-baseline.md`](../../../../docs/learning/2026-09-21-transcription-quality-baseline.md).
They talk to `whisper-server` / `llama-server` over plain HTTP and print one
JSON line per case. They never touch the app's own data, config, or running
engines: every command below starts a second, throwaway server instance on a
spare port, using the app's own binaries and arguments.

Not part of the build, lint, or test globs — `bun run verify` does not lint,
format, type-check, or run `.py` files. Run these with a system Python 3
(standard library only, no `pip install`).

## Files

- `tx.py` — posts WAV clips to whisper-server's `/inference`, once per
  requested language, and prints wall time, CPU time, per-segment
  `no_speech_prob` and `avg_logprob`, and the transcribed text.
- `llm.py` — posts a short "Ask" and a longer bilingual-transcript "Ask" to
  llama-server's `/v1/chat/completions`, prints timings and token rates, then
  the process's memory footprint (`footprint -p`) and RSS.
- `en_long.txt` / `es_long.txt` — the English/Spanish paragraphs `llm.py`
  interleaves into a synthetic 22-turn bilingual transcript for the `ask_es`
  case.

WAV clips are not committed; generate them locally (below).

## 1. Generate speech clips with `say`

macOS `say`, 16 kHz mono 16-bit PCM (`--data-format=LEI16@16000` — the same
format the app sends whisper-server). English uses voice `Daniel`; Spanish
uses `Eddy (Spanish (Mexico))`.

```sh
say -v Daniel --data-format=LEI16@16000 -o en_Yeah.wav "Yeah."
say -v Daniel --data-format=LEI16@16000 -o en_Okay.wav "Okay."
say -v Daniel --data-format=LEI16@16000 -o en_Soundsgood.wav "Sounds good."
say -v Daniel --data-format=LEI16@16000 -o en_Perfect.wav "Perfect."
say -v Daniel --data-format=LEI16@16000 -o en_long.wav "$(cat en_long.txt)"

say -v "Eddy (Spanish (Mexico))" --data-format=LEI16@16000 -o es_Muybien.wav "Muy bien."
say -v "Eddy (Spanish (Mexico))" --data-format=LEI16@16000 -o es_Perfecto.wav "Perfecto."
say -v "Eddy (Spanish (Mexico))" --data-format=LEI16@16000 -o es_Gracias.wav "Gracias."
say -v "Eddy (Spanish (Mexico))" --data-format=LEI16@16000 -o es_Sclaro.wav "Sí, claro."
say -v "Eddy (Spanish (Mexico))" --data-format=LEI16@16000 -o es_long.wav "$(cat es_long.txt)"
```

## 2. Generate silence and noise clips

Plain stdlib `wave`, no dependencies:

```python
import random
import struct
import wave

def write_wav(path, samples, rate=16000):
    with wave.open(path, "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(rate)
        w.writeframes(struct.pack(f"<{len(samples)}h", *samples))

rate = 16000
write_wav("silence.wav", [0] * rate)  # 1 s of digital silence
write_wav("noise_quiet.wav", [random.randint(-200, 200) for _ in range(int(rate * 0.8))])  # low noise
write_wav("noise_breath.wav", [random.randint(-800, 800) for _ in range(int(rate * 0.6))])  # louder noise
```

## 3. Start whisper-server and llama-server standalone

Spare ports, the same arguments the app itself passes
(`apps/desktop/src/main/transcription/whisper-process.ts` and
`apps/desktop/src/main/reasoning/llama-process.ts`), so the numbers reflect
the real runtime. Binaries and models live under the app's `userData`
directory (`~/Library/Application Support/desktop`), at
`runtimes/<name>/<version>/<name>` and `models/<engine>/<file>` respectively —
do not run these against or write into that directory; only _read_ the
binary/model paths from it.

```sh
"$HOME/Library/Application Support/desktop/runtimes/whisper-server/v1.9.2/whisper-server" \
  -m "$HOME/Library/Application Support/desktop/models/whisper/ggml-large-v3-turbo.bin" \
  --host 127.0.0.1 --port 8090 -t 4 &
echo $! > whisper.pid

"$HOME/Library/Application Support/desktop/runtimes/llama-server/<version>/llama-server" \
  -m "$HOME/Library/Application Support/desktop/models/llm/<model-file>.gguf" \
  --host 127.0.0.1 --port 18732 -t 4 --no-webui -c 8192 --reasoning off &
echo $! > llama.pid
```

`--reasoning off` disables the Qwen3.5 tiers' thinking mode, so `llm.py`'s
`gen_tok_s`/`reasoning_len` measure the answer itself rather than hidden
reasoning tokens; drop it for a model with no reasoning mode (e.g. Phi-3.5
Mini). Wait for `listening on http://127.0.0.1:<port>` in each server's
stderr/log before running the benchmarks.

## 4. Run the benchmarks

```sh
python3 tx.py --port 8090 --pid "$(cat whisper.pid)" \
  en_Yeah.wav en_Okay.wav en_Soundsgood.wav en_Perfect.wav en_long.wav \
  es_Muybien.wav es_Perfecto.wav es_Gracias.wav es_Sclaro.wav es_long.wav \
  silence.wav noise_quiet.wav noise_breath.wav

python3 llm.py --port 18732 --pid "$(cat llama.pid)"
```

Each line printed is one JSON object; redirect to a file and post-process
with `jq` from there. Stop both servers when done:

```sh
kill "$(cat whisper.pid)" "$(cat llama.pid)"
```

# Handoff: transcription, as of 2026-09-22

Written when the owner moved to a second machine. Everything below is on
GitHub; nothing important lives only in a local checkout.

## What changed today, in order

1. **Invented text was traced and fixed.** A real stand-up had 77 of 116
   microphone segments come back as "Thank you." — caused by typing and knocks
   on the desk reaching Whisper. whisper-server now runs Silero VAD
   (ADR-0016, PR #59). In the next real call with deliberate typing: 1 of 47.
2. **The benchmark became tooling** (`tools/stt-bench`, PR #60), because the
   same questions keep coming back and half of the answers only existed in a
   terminal.
3. **The documentation site grew a Desktop section** (PR #61): the pipeline,
   invented text, engine comparison, how to measure, and how to set up a
   machine.
4. **Parakeet was measured, then integrated** (PR #62, ADR-0017): both engines
   ship and a session picks, engine and model as one choice.

## Where things stand

|                       | State                                                                                                                           |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| `main`                | Silero gate, `tools/stt-bench`, the docs site section                                                                           |
| PR #62                | Engine choice + Parakeet, green, **not merged**                                                                                 |
| `spike/streaming-stt` | The original spike. Superseded: its code landed in PR #62 and its measurements in `docs/learning/`. Keep for history or delete. |

Older open PRs (#38, #45, #47, #51) are untouched by this work.

## The numbers that drive the decisions

Measured on an M5 Pro, both engines on identical segments
(`docs/learning/2026-09-22-streaming-stt-spike.md`):

|                                   | Whisper large-v3-turbo | Parakeet TDT 0.6B v2 |
| --------------------------------- | ---------------------- | -------------------- |
| WER, LibriSpeech test-clean (300) | 3.60%                  | **1.73%**            |
| Per-segment p50 / p95             | 950 / 1224 ms          | **195 / 544 ms**     |
| With Qwen generating, p50         | 1472 ms                | **195 ms**           |
| Languages                         | 99                     | English only         |

And the ones that say what _not_ to change: cutting a segment sooner than
560 ms of silence takes the error from 12.7% to 19.4%, and a 6 s maximum takes
it to 18.4%. Both stay where they are.

## On the new machine

`apps/documentation` → **Desktop overlay → Setting up a machine** has the full
version. The short one, for a machine with less disk:

```bash
bun install --frozen-lockfile
bun run setup:local --whisper-model small.en --llm-model qwen3.5-2b-instruct  # ~1.9 GB
bash apps/desktop/scripts/setup-local-sherpa.sh                               # ~690 MB, optional
bun run doctor:local --smoke
```

Grant **Microphone** and **Screen Recording** to the terminal that launches the
app, not to Electron.

Check which engine really ran, every time, in
`~/Library/Application Support/desktop/logs/desktop-<date>.jsonl`:

```json
{
  "event": "transcription.ready",
  "fields": { "engine": "local-parakeet", "model": "large-v3-turbo", "vad": false }
}
```

That line exists because a session once looked like a test of Parakeet and was
really Whisper.

## What is open, in the order I would take it

1. **Provisional ("grey") captions.** Measured, not built: re-decoding the open
   segment every 400 ms puts words on screen in 400 ms, revises 16% of them,
   and costs ~100 ms of CPU per refresh. It does not touch the confirmed
   transcript, and it is the honest way to make the app feel live — Whisper
   could never have afforded it.
2. **Parakeet's install is not checksum-pinned** (ADR-0017's own gap). This
   must close before any packaged release.
3. **Per-token confidence is parsed and dropped.** Parakeet separates invented
   text from real speech by an order of magnitude; D25's filter has wanted that
   signal since it was written.
4. **The UI for who is speaking.** The owner's sketch: one live row per channel
   instead of "1 segments processing · Speech in progress". `speakingChannels`
   already exists in the engine state, so this needs no engine work.
5. **Digest and Recap still resolve Gemini** while the session answers with
   Qwen — a session that ran fully locally still fails its digest with "No
   Gemini API key".
6. **Speaker separation inside `them`.** Needs an ADR: D6/N5 says labels come
   from the channel, and `Speaker` is a closed `"me" | "them"` type that the
   event log and the UI both read.

## Things worth not relearning

- **Turbo's strict env mode drops any variable a task does not declare**, so an
  env-var feature switch silently does nothing through `bun run dev:desktop`.
- **The log redacts by default**: a new string field shows up as `<key>Chars`
  until it is added to `SAFE_STRING_KEYS`.
- **sherpa-onnx's N-API addon cannot load in Electron** ("External buffers are
  not allowed"), and `utilityProcess` runs the same Node. The engine is a child
  process for that reason, not by preference.
- **The sherpa server exits on a malformed payload** rather than rejecting it,
  and writes `log.txt` into its working directory unless `--log-file` says
  otherwise.

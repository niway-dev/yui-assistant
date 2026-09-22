# Spike: Parakeet TDT 0.6B v2 vs Whisper large-v3-turbo

**Date:** 2026-09-22 · **Machine:** MacBook M5 Pro, 24 GB · **Branch:**
`spike/streaming-stt` (throwaway; only this note is meant to survive).

The question the owner asked: Whisper is what we have — should we keep it?

## 1. Method

The fixture is the owner's own voice: one take, 3 min 31 s, read from
`spikes/streaming-stt/fixtures/monologue-script.md` and `short-answers.md`,
with deliberate typing and knocking during the marked paragraph and over the
final ~29 s of silence. The scripts are committed, so the reference transcript
is exact; the audio is not.

Both engines received **the same 47 segments**, cut by the app's own VAD
(`DEFAULT_VAD_CONFIG`: 560 ms of silence closes a segment, 12 s maximum). A
whole-file benchmark was rejected: the app never sends a whole file, and the
per-segment cost is what a person feels.

- **Whisper:** `whisper-server` v1.9.2, `large-v3-turbo`, `-t 4`, Metal,
  `--vad` with Silero v5.1.2 (ADR-0016) — the current production setup.
- **Parakeet:** `sherpa-onnx-nemo-parakeet-tdt-0.6b-v2-int8` (633 MB) through
  `sherpa-onnx-node` v1.13.x, 4 CPU threads, no GPU.

Scoring reuses the app's own `wordErrorRate`. Numbers are normalized to words
on both sides ("14" ↔ "fourteen"), because one engine writes digits and the
other spells them out; without that the score would measure formatting.

## 2. Results

|                                        | Whisper large-v3-turbo  | Parakeet TDT 0.6B v2 int8 |
| -------------------------------------- | ----------------------- | ------------------------- |
| WER                                    | **12.72%**              | **12.72%**                |
| Substitutions / deletions / insertions | 25 / 3 / 8              | 25 / 5 / 6                |
| Per-segment latency p50                | 858 ms                  | **65 ms**                 |
| Per-segment latency p95                | 971 ms                  | **228 ms**                |
| Per-segment latency max                | 999 ms                  | **297 ms**                |
| Total decode, 47 segments              | 40.3 s                  | **4.3 s**                 |
| Proper nouns missed                    | Cristian, Ana, Gabriela | Cristian, Ana             |
| Negations kept                         | yes                     | yes                       |
| Short answers (20) recognised          | 20                      | 20                        |
| Invented words in the typing-only tail | **0**                   | **0**                     |
| Peak RSS                               | 1.65 GB (server)        | 1.21 GB (process)         |
| Weights on disk                        | 1.62 GB                 | 0.63 GB                   |
| Model load                             | seconds (Metal)         | 1.1 s                     |
| Hardware used                          | GPU (Metal)             | CPU only                  |

**Accuracy is a tie, to the word.** Both scored 12.72% on the same 283-word
reference, and both made most of the same mistakes, because the owner also
misread parts of the script ("Do you not think" for "I do not think", "Lina.
Lima" for "Lima"). Those misreads count against both engines equally.

Where they differ:

- Whisper produced "Back to YouTube" where the audio says "back to you", and
  "Gabriella" for "Gabriela"; Parakeet got both.
- Parakeet produced "measuriti" for "measured it on", and "Skydock" where
  Whisper produced "Canada" (the script says "Scaladoc"; neither is right).
- Whisper writes digits and casing; Parakeet spells numbers out ("two point
  seven point three"), which the app would have to normalize for display.

**Latency is not a tie: Parakeet is about 13× faster per segment**, on CPU,
while Whisper had the GPU. The longest segment Parakeet decoded took 297 ms;
Whisper's median was 858 ms.

**Neither invented anything over the typing tail.** That is Silero doing its
job on Whisper's side (ADR-0016), not Whisper improving. On Parakeet's side the
same two segments also came back empty, without any VAD.

## 3. Integration: it does not load inside Electron

`sherpa-onnx-node` loads fine in plain Node 24 and fails inside Electron 44.1.1:

```
Error: External buffers are not allowed
```

Electron forbids the N-API external-buffer path the addon uses. So the binding
cannot run in the main process, and `utilityProcess` runs the same Node.
This is not a blocker, because it is the architecture the app already has:
`whisper-server` is a child process reached over HTTP (`whisper-process.ts`).

The prebuilt sherpa-onnx release for macOS arm64 (59 MB,
`sherpa-onnx-v1.13.8-osx-arm64-shared-no-tts`) includes
`sherpa-onnx-offline-websocket-server` — the direct counterpart of
`whisper-server`, with the same readiness/spawn/kill shape the app's
`startWhisperServer` already implements. The CLI in that same package decoded a
segment with RTF 0.049 and returned per-token log probabilities, which is the
confidence signal D25's filter lacks today.

It also ships `sherpa-onnx-offline-speaker-diarization`, which is the tool the
diarization question would need later.

## 4. What this does and does not settle

Settled:

- Parakeet matches Whisper's accuracy on this fixture and is ~13× faster per
  segment, on CPU, with a 1 GB smaller model.
- The integration path is a child process, exactly like today's engine.
- Per-token confidence becomes available, which Whisper's `no_speech_prob`
  never gave us.

Not settled:

- **One voice, one fixture, one accent.** No multi-speaker meeting audio was
  tested (the public-video fixtures were not processed).
- **Parakeet v2 is English-only.** The app is locked to English today
  (`TRANSCRIPTION_LANGUAGE`), so nothing breaks now, but Spanish would need
  v3 (25 languages) and its own measurement.
- **The websocket server was not driven end to end** — only the CLI and the
  Node binding were.
- **Nothing was measured with Qwen loaded.** Parakeet on CPU and Qwen on GPU
  should not fight, but that is an assumption until measured.
- **The app's serial queue is untouched.** One in-flight request for both
  channels (`transcription-service.ts`) still serializes two speakers, and a
  faster engine shortens that wait without removing it.

## 5. Recommendation

Adopt Parakeet as the default transcription engine, behind the existing
`TranscriptionPort`, with whisper-server kept as a selectable alternative (the
owner's decision of 2026-09-22), and run it as a child process the way
whisper-server runs today.

Before that lands it needs, in order: the websocket server driven end to end
with the app's readiness and shutdown machinery; a measurement with Qwen
loaded; and an engine ADR recording this comparison, the Electron limitation,
and the English-only scope of v2.

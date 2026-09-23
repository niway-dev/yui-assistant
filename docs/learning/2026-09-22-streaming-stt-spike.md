# Spike: Parakeet TDT 0.6B v2 vs Whisper large-v3-turbo

**Date:** 2026-09-22 · **Machine:** MacBook M5 Pro, 24 GB · **Branch:**
`spike/streaming-stt`; the tooling now lives in `tools/stt-bench`.

The question the owner asked: Whisper is what we have — should we keep it?

**Outcome:** both engines ship, and the session chooses
(`docs/adr/0017-two-local-transcription-engines.md`). Parakeet wins on
accuracy and latency; Whisper stays because Parakeet v2 hears English only.

## 1. Method

Two fixtures, for two different questions: the owner's own voice (§2), which
is the product's real input, and LibriSpeech `test-clean` (§3), which has an
exact reference and no reader error. Both engines received identical audio.

The first fixture is the owner's own voice: one take, 3 min 31 s, read from
`tools/stt-bench/fixtures/monologue-script.md` and `short-answers.md`,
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

## 2. Results on the owner's own voice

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

## 3. LibriSpeech test-clean: 300 utterances, 40 native speakers

The owner's fixture is one voice reading a script, and a misread costs both
engines equally while hiding small differences — the owner's own objection.
LibriSpeech `test-clean` answers it: exact reference transcripts, 40 native
speakers, and the set these models publish numbers against. Every 8th
utterance was taken (stride sampling, for speaker variety), 300 in all,
36.5 minutes of audio, each decoded as its own segment.

Its bias, stated plainly: read audiobook speech in a quiet room. It measures
which engine hears words better, not which survives a meeting.

|                      | Whisper large-v3-turbo | Parakeet TDT 0.6B v2 int8 |
| -------------------- | ---------------------- | ------------------------- |
| WER (300 utterances) | 3.60%                  | **1.73%**                 |
| Substitutions        | 147                    | **81**                    |
| Deletions            | 34                     | **14**                    |
| Insertions           | 35                     | **9**                     |
| Per-utterance p50    | 950 ms                 | **195 ms**                |
| Per-utterance p95    | 1224 ms                | **544 ms**                |
| Per-utterance max    | 1830 ms                | **1269 ms**               |
| Empty results        | 0                      | 0                         |

**Parakeet's error rate is half of Whisper's** on 5,996 reference words, and it
makes fewer mistakes of every kind. On the owner's own recording the two tied
at 12.72% — that number was dominated by the owner's misreads, which is exactly
why this second fixture was run.

### With Qwen 4B loaded and generating

The remaining worry was contention: the reasoning model holds the GPU and 3.1 GB
of memory during a session. Measured on the first 60 utterances, first with
`llama-server` loaded but idle, then with a loop keeping it generating:

|          | Whisper idle | Whisper busy | Parakeet idle | Parakeet busy |
| -------- | ------------ | ------------ | ------------- | ------------- |
| p50      | 1000 ms      | 1472 ms      | **155 ms**    | **195 ms**    |
| p95      | 1516 ms      | 2190 ms      | **414 ms**    | **440 ms**    |
| max      | 1863 ms      | 2582 ms      | **531 ms**    | **745 ms**    |
| WER (60) | 2.42%        | 2.42%        | **1.17%**     | **1.17%**     |

Both slow down under load; Whisper's median grows 47% against Parakeet's 26%,
and Parakeet stays roughly 7× faster. Accuracy is unaffected either way.

## 4. Integration: it does not load inside Electron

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

### The prototype, running in the app

Built on this branch and verified, not argued (`INVISIBLE_STT_ENGINE=parakeet`):

- `sherpa-process.ts` spawns the server, waits for readiness and reaps it.
  Readiness is a real decode of 100 ms of silence, because this server has no
  `/health` — it prints "Started!" before it can answer. **1.9 s to ready.**
- `sherpa-transcription.ts` is a `TranscriptionPort`: it decodes the WAV the
  app already builds, sends sample rate + byte length + float32 frames of
  10 KiB, and parses the reply. Five unit tests cover the wire format.
- `stt-engine-override.ts` swaps the engine through the service's existing
  `locate` / `startProcess` / `createPort` seams.
- `scripts/setup-local-sherpa.sh` installs the runtime and weights.

**`transcription-service.ts` did not change at all.** A second engine needed no
surgery, which is the strongest evidence that the port abstraction holds.

Two rough edges the shipped version must handle:

- **The server exits on a malformed payload** instead of rejecting it. The
  prototype treats an exit as the engine dying, as the whisper path does.
- **No orphan record.** `whisper-process.ts` writes one with pid/start-time
  identity so the next launch can reap a leftover; this prototype does not, and
  a real integration should reuse that machinery rather than repeat it.

## 5. Noise, without a VAD — and the confidence signal

Parakeet is a transducer, so it cannot fall into a language-model prior the
way Whisper falls into "Thank you." It is still **not silent on noise**. The
eight synthetic clips from ADR-0016's measurement, decoded with no VAD at all:

| Clip                | Whisper, no VAD | Parakeet, no VAD |
| ------------------- | --------------- | ---------------- |
| 1 s digital silence | "Thank you."    | empty            |
| 0.8 s quiet noise   | "Thank you."    | "Okay."          |
| 0.6 s louder noise  | "."             | "Uh"             |
| 0.5 s typing        | "Thank you."    | "Okay."          |
| 2 s typing          | "."             | empty            |
| 6 s typing          | "."             | empty            |
| single knock        | "Thank you."    | "Uh"             |
| three knocks        | "Thank you."    | empty            |

Four of eight produce something. The failure mode is milder — a filler word,
not a sentence — but a transcript full of "Okay." from a keyboard is still
wrong, and "Okay." is a word the reasoning model would act on.

**Per-token confidence separates them cleanly.** The same clips, with the mean
`ys_log_probs` the websocket server returns:

| Input                             | Text    | Mean log prob   |
| --------------------------------- | ------- | --------------- |
| quiet noise                       | "Okay." | **-0.474**      |
| 0.5 s typing                      | "Okay." | **-0.547**      |
| single knock                      | "Uh"    | **-1.015**      |
| breath noise                      | "Uh"    | **-1.040**      |
| synthetic "Yeah." / "Okay."       | correct | -0.012 / -0.024 |
| owner's real "Yeah." / "Not yet." | correct | -0.091 / -0.014 |
| owner's 10 s opening sentence     | correct | -0.047          |

An order of magnitude apart on this sample: everything invented sits below
-0.45, everything real above -0.10. A threshold near -0.3 would drop all four
without touching any real answer — the confidence rule D25 wanted and
whisper-server's inert `no_speech_prob` never allowed. It is n=12, so it is a
promising lever to measure, not a tuned constant.

So a VAD stays worth having with either engine. Under Parakeet it would move
from whisper-server's `--vad` flag (ADR-0016) into our own pipeline, where it
also gives exact segment boundaries for diarization later.

## 6. Shortening the cut, and the provisional layer

The owner's reaction to the first real Parakeet session: the text felt more
interactive, and the remaining wait is ours, not the engine's. A segment only
closes after 560 ms of silence (`DEFAULT_VAD_CONFIG`), so the engine's 65 ms is
a small part of what a person waits for.

### Cutting sooner costs accuracy

The owner's recording, re-cut at four silence thresholds and decoded by
Parakeet each time:

| Silence to close   | Segments | Decode p50 | Wait to text (p50) | WER        | Invented words in the typing tail |
| ------------------ | -------- | ---------- | ------------------ | ---------- | --------------------------------- |
| 200 ms             | 90       | 173 ms     | **373 ms**         | 21.55%     | 11                                |
| 300 ms             | 73       | 44 ms      | **344 ms**         | 19.43%     | 3                                 |
| 400 ms             | 60       | 48 ms      | 448 ms             | 16.25%     | 0                                 |
| **560 ms (today)** | 47       | 62 ms      | 622 ms             | **12.72%** | 0                                 |

Cutting sooner nearly halves the wait and nearly doubles the error: a segment
that ends mid-sentence takes the engine's context away at the boundary, and at
200 ms keyboard noise starts producing words again. **So the confirmed layer
stays at 560 ms.**

### The grey layer is not a shorter cut

The roadmap's provisional layer
(`docs/specs/2026-09-04-provisional-live-captions-roadmap.md`) leaves
segmentation alone: while a segment is still open, the audio captured so far is
decoded again every few hundred milliseconds and shown greyed, then replaced by
the confirmed text when the segment closes. Measured on the owner's recording,
over the 24 segments longer than 2 s (`provisional-probe.ts`):

| Refresh | Provisional decodes | Decode p50 / p95 | First grey text | Words revised | Last grey vs confirmed |
| ------- | ------------------- | ---------------- | --------------- | ------------- | ---------------------- |
| 400 ms  | 320                 | 101 / 274 ms     | **400 ms**      | 16.4%         | 15.4%                  |
| 600 ms  | 210                 | 102 / 271 ms     | 600 ms          | 13.0%         | 14.2%                  |

Reading: the first words appear as soon as the refresh interval, one word in
six or seven changes as more audio arrives (the flicker a person sees), and the
last grey text differs from the confirmed text by about 15% — mostly the audio
the final refresh had not heard yet.

The cost is CPU, not accuracy: about 100 ms of decode per refresh per open
channel, on top of the confirmed decode. At 400 ms that is roughly a quarter of
one core per channel while someone is speaking. Whisper could not have afforded
this — its own decode is 858 ms, longer than the refresh interval.

**This is the honest way to give the owner what they felt**: grey text inside
400 ms for reading along, and the same 12.72% confirmed transcript as today for
the record and for the reasoning model. Nothing in the transcript, the event log
or an Ask changes.

## 7. What this does and does not settle

Settled:

- Parakeet halves Whisper's error rate on LibriSpeech (1.73% against 3.60%),
  ties on the owner's own misread-heavy recording, and is 5-13× faster per
  segment, on CPU, with a 1 GB smaller model.
- It stays fast while Qwen generates: p50 195 ms against Whisper's 1472 ms.
- The integration path is a child process, exactly like today's engine.
- Per-token confidence becomes available, which Whisper's `no_speech_prob`
  never gave us.

Not settled:

- **No meeting audio.** Both fixtures are one speaker at a time, read aloud,
  without crosstalk or room noise. The public GitLab-meeting videos were not
  processed, so nothing here measures overlap or far-field speech.
- **Parakeet v2 is English-only.** The app is locked to English today
  (`TRANSCRIPTION_LANGUAGE`), so nothing breaks now, but Spanish would need
  v3 (25 languages) and its own measurement.
- **The provisional layer is measured, not built.** It needs a second port
  shape (partial/final), a renderer that can replace text, and a rule for which
  channel refreshes while both are open.
- **Flicker is a number here, not an experience.** 16% of shown words changing
  may read as lively or as distracting; only the built thing answers that.
- **The app's serial queue is untouched.** One in-flight request for both
  channels (`transcription-service.ts`) still serializes two speakers, and a
  faster engine shortens that wait without removing it.

## 8. Recommendation

Adopt Parakeet as the default transcription engine, behind the existing
`TranscriptionPort`, with whisper-server kept as a selectable alternative (the
owner's decision of 2026-09-22), and run it as a child process the way
whisper-server runs today.

Before that lands it needs, in order: a real session driven through the
prototype; orphan-process handling and a pinned, checksummed install path
(ADR-0012 is explicit that running a downloaded binary needs more than a URL);
an engine choice in `AppSettings` rather than an environment variable; and an
engine ADR recording this comparison, the Electron limitation, and the
English-only scope of v2.

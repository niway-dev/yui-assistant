# Transcription quality baseline and model options — input for planning

> Status: evidence and options, 2026-09-21. The only code change on the branch
> that adds this document is the English language lock (§3). Everything else is
> measurement, analysis and published data to feed a plan; nothing here commits
> an implementation. Each number is tagged **measured** (on this machine, this
> session), **published** (vendor or third-party, not verified here) or
> **estimated** (derived by reasoning, stated how).

## 1. Why this exists

The owner's first real sessions with local Whisper (2026-09-21) were unpleasant:

- invented phrases ("Thank you.", "Bye.", "Спасибо.") appeared on the microphone
  channel;
- the language flipped to Russian or German;
- Spanish speech came out as English translations.

The owner speaks only Spanish and English. September 16 sessions have no
`events.jsonl`, so these were the first sessions in which this app transcribed
anything: the defects are latent pipeline behavior, not a regression from the
local-setup work (PR #52 did not touch the transcription path).

## 2. Machine and method

- Apple M5 Pro, 24 GiB unified memory, macOS 26 (Darwin 25.6), 10 logical CPUs.
- Engines were the installed app artifacts, started as standalone processes on
  separate ports with the app's own arguments. They did not touch the app's
  records or data:
  - whisper.cpp v1.9.2 with `ggml-large-v3-turbo.bin`, `-t 4`;
  - llama.cpp b10865 with Phi-3.5 Mini Q4_K_M, `-t 4 -c 8192 --no-webui`.
- Audio: synthetic `say` speech. English used voice Daniel (en_GB); Spanish used
  Eddy (es_MX). Clips were 16 kHz mono 16-bit, plus generated silence and low
  Gaussian noise. Synthetic speech is cleaner than a real call, so accuracy
  figures are **upper bounds**.
- Memory is `footprint` physical footprint, which includes Metal allocations.
  CPU is the process CPU-time delta per request. GPU utilization and energy were
  **not** measured, because they need `sudo powermetrics`.
- Real-session statistics come from the owner's stored sessions, read-only.

## 3. Language: what `auto` did and what the lock does

The app sent `language=auto` on every segment. Since this branch it sends `en`
(`apps/desktop/src/main/transcription/whisper-server-transcription.ts`). The Home
screen's language select now shows "English" instead of the former
"Detect automatically".

**Measured**, large-v3-turbo:

| Clip                      | `language=en`                                                                       | `language=auto`                          |
| ------------------------- | ----------------------------------------------------------------------------------- | ---------------------------------------- |
| English paragraph, 21.8 s | correct except "Scalar" → "Scala"                                                   | identical                                |
| Spanish paragraph, 19.6 s | **translated to English**, with errors ("compromethemos", "the Tuesday" for jueves) | correct Spanish; "migrar" → "mirar"      |
| "Muy bien" (0.85 s)       | "We big."                                                                           | "We big." (detected English)             |
| "Perfecto", "Gracias"     | kept verbatim                                                                       | kept verbatim (detected Spanish)         |
| "Sí, claro"               | "Si, claro."                                                                        | "Sí, claro."                             |
| Short English words       | all correct                                                                         | all correct                              |
| Time per short segment    | **0.86 s**                                                                          | **1.28 s** (+0.42 s, language detection) |

Conclusions:

- The lock removes the Russian and German misfires and saves about 0.4 s per
  segment.
- **Locking to English translates Spanish speech into English.** The lock is
  right for English calls and wrong for Spanish ones.
- `auto` misdetects short clips even between the two languages the owner uses
  ("Muy bien" came back as English).

### A Spanish switch during a call

This is feasible and moderate in size. It is not elaborate. The language is a
per-request field, so a switch changes only the **next** segment. It does not
touch the event log, Ask or Recap. The work involved:

1. a `transcriptionLanguage` value (`en` | `es`) held by the main process and read
   per request;
2. one IPC setter in the typed `contextBridge` API;
3. a control on the overlay plus an optional global shortcut, persisted as the
   profile or session default.

Variants to decide on:

- **Per channel:** "me" in Spanish, "them" in English. Mixed calls are common.
- **Bounded auto:** run detection and accept only `en` or `es`, re-running with
  the more likely of the two otherwise. This roughly doubles the cost of
  misdetected segments, and short clips still misdetect (above).

## 4. Invented text ("Thank you.") — root cause measured

**Measured**, `language=en`:

| Input                      | Output       | `no_speech_prob` | First-word probability |
| -------------------------- | ------------ | ---------------- | ---------------------- |
| 0.6 s digital silence      | "Thank you." | 1.8e-10          | 0.25                   |
| 0.5 s quiet noise          | "Thank you." | 1.8e-10          | 0.12                   |
| 0.4 s louder noise         | "."          | ~0               | —                      |
| Real "Yeah." / "Okay."     | correct      | ~1e-10           | 0.86 / 0.70            |
| Real "Perfecto."           | correct      | ~1e-11           | 0.92                   |
| Real "Muy bien" → "We big" | wrong        | ~1e-11           | 0.50                   |

Findings:

1. **Existing defect: the app's no-speech filter never fires.**
   `packages/overlay-core/src/transcript-filter.ts` drops segments with
   `noSpeechProb >= 0.6`. whisper-server v1.9.2 reports about 1e-10 for silence
   and for speech alike, so the D25 filter is inert in practice.
2. **Whisper invents text whenever it receives a clip without speech.** The fix
   belongs upstream: do not send non-speech audio. The current VAD opens a
   segment after 40 ms above an RMS threshold (`vad.ts`, `onsetConfirmFrames: 2`),
   so breaths, keyboard noise and room noise qualify.
3. **Available levers.** Silero in whisper-server was adopted on 2026-09-22
   (ADR-0016, measurements in `2026-09-22-silero-vad-gate.md`):
   - whisper-server v1.9.2 has built-in Silero VAD (`--vad --vad-model`), a
     neural speech detector, plus `--suppress-nst`;
   - Silero or FluidAudio VAD could run on our side instead;
   - first-word probability (hallucinations 0.12–0.25 against 0.50–0.92 for real
     words here) is a promising secondary signal, but the sample is small and
     synthetic.
4. The junk-phrase list lacks the plain forms seen in real sessions: "Thank you.",
   "Bye.", "Gracias.", "Спасибо.". Extending it is safe only in combination
   with another signal, because people really say these words.

## 5. Why a "< 1 s" cutoff was rejected

This was proposed in conversation and **is not recommended**:

- **Real interview (158 segments):** 53 (34 %) were under 1 s, and nearly all
  were real speech: "Yes.", "Ask her.", "Where are you?", "Okay, one second.",
  "I'm okay with that.", "Thank you, Nick.".
- **Owner's test session (67 segments):** 36 were under 1 s, and most of those
  on the microphone channel were invented.
- **Synthetic clips:** "Muy bien" 0.85 s, "Perfecto" 0.90 s, "Gracias" 0.97 s,
  "Yeah" 0.43 s, "Okay" 0.60 s, "Perfect" 0.66 s. Each includes a little
  synthesizer padding, so a real speaker is likely faster still. **Every one
  would be lost.**

Duration does not separate real short replies from inventions. Speech
probability (neural VAD), first-word probability and energy relative to the
channel's noise floor are the candidates. They must be validated on real
recordings of the owner in both languages.

## 6. Vocabulary prompt

**Measured:** passing `prompt=Swagger, Scalar, Figma, Ashley.` changed "Swagger to
Scala" into "Swagger to Scalar". whisper-server supports `prompt` and
`--carry-initial-prompt`. A per-profile vocabulary (names, products, jargon)
plus the tail of the previous segment are low-cost candidates. Known risk: a
prompt can bias the model toward prompt words in silence. Evaluate that together
with §4.

### Non-native accent (owner report, 2026-09-21)

The owner, a Latin American English speaker, said "sorry, did you put it in
Slack?". It was transcribed as something else, while the remote speaker's
"Slack" came out right. Likely contributors, none yet isolated:

1. Whisper's error rate is higher on accented English than on native speech.
2. The microphone channel carries room acoustics and noise; the remote channel
   is a clean digital stream.
3. With the language locked to English, the decoder picks the nearest English
   words it is confident about.
4. Short product names are especially fragile without context.

Candidate mitigations, in order of cost:

- a per-profile vocabulary prompt ("Slack", "Scalar", teammates' names);
- carrying the previous segment's text as context;
- microphone noise handling (§10);
- the full `large-v3` model (slower) or another engine (§8), to be judged on a
  fixture of the owner's own voice.

## 7. Current stack cost on this machine (measured)

| Component                            | Startup (warm cache) | Memory (footprint)                                 | CPU per request                 | Throughput                                    |
| ------------------------------------ | -------------------- | -------------------------------------------------- | ------------------------------- | --------------------------------------------- |
| whisper-server, large-v3-turbo       | 1.25 s               | 1.63 GB idle → 1.68 GB after work                  | 0.01–0.09 s (GPU does the work) | 0.86 s per short segment; 1.2 s per 20 s clip |
| llama-server, Phi-3.5 Q4_K_M, 8K ctx | 1.86 s               | 3.15 GB footprint; 5.3 GB RSS incl. mapped weights | not separated                   | prompt 963 tok/s; generation 29 tok/s         |
| Electron dev app, 7 processes        | —                    | about 0.65 GB RSS, idle                            | —                               | —                                             |

Observations:

- Whisper's cost is almost flat per segment, because the model always processes
  a 30 s window. Many tiny segments cost the same as long ones: 53 short
  segments ≈ 45 s of GPU time in one interview.
- Cold startup, after a reboot with nothing in the page cache, is much slower.
  Earlier notes recorded about 8 s for Whisper, and the first local Ask exceeded
  20 s.
- **A realistic Ask on Phi:** a 2,253-token transcript plus a question, with 200
  output tokens, took 9.2 s after a warm load. Quality problems:
  - the answer did not stop, restating the question and starting over;
  - it invented a detail ("jueves a temprano").
- **Context slots (resolves U1 from the PR #52 review):** llama-server starts
  4 slots with a unified KV cache, `n_ctx_slot = 8192`. One request can use the
  full 8K context.
- **Total resident set with both engines:** about 7.6 GB of 24 GB with Phi, about 6 GB with Qwen3.5 4B (§9), before the
  owner's other apps. System free pages were low at measurement time, although
  inactive memory was reclaimable.

## 8. Speech-to-text options

Accuracy is word error rate (WER; lower is better).

| Model                                          | Status    | Languages                        | Streaming (text while speaking)                       | Runs on (Mac)                     | Disk                                                | RAM                                                                         | CPU load            | Speed on Apple Silicon                      | Accuracy EN                                             | Accuracy ES                                              | Invents / translates?                                            | License / effort                                       |
| ---------------------------------------------- | --------- | -------------------------------- | ----------------------------------------------------- | --------------------------------- | --------------------------------------------------- | --------------------------------------------------------------------------- | ------------------- | ------------------------------------------- | ------------------------------------------------------- | -------------------------------------------------------- | ---------------------------------------------------------------- | ------------------------------------------------------ |
| **Whisper large-v3-turbo** (whisper.cpp)       | current   | ~99                              | no (segments)                                         | GPU (Metal)                       | 1.6 GB                                              | **1.7 GB (measured)**                                                       | very low (measured) | 0.86 s per segment (measured)               | ~3 % LibriSpeech clean (published)                      | large-v3: 3.1 % FLEURS (published); turbo somewhat worse | yes: invents on silence, translates on wrong language (measured) | MIT; in place                                          |
| **Parakeet TDT 0.6B v3** (FluidAudio, Core ML) | candidate | 25 European, including EN and ES | vendor claims streaming with end-of-utterance; verify | **Neural Engine**                 | ~0.6–1.2 GB (estimated from 0.6B params)            | est. < 1.5 GB (the published ~16 GB figure is for PyTorch GPU, not Core ML) | low (ANE)           | ~110× real time batch on M4 Pro (published) | ~1.9 % LibriSpeech clean (published)                    | 3.45 % FLEURS (published)                                | no translation mode; hallucination profile unmeasured            | CC-BY-4.0 weights, Apache-2.0 SDK; Swift sidecar + ADR |
| **Apple SpeechAnalyzer** (macOS 26)            | candidate | ~30 locales, including EN and ES | yes                                                   | OS-managed (ANE)                  | OS-managed assets                                   | outside the app's process; unmeasured                                       | low (published)     | ~2× Whisper turbo (published, third-party)  | third-party claims beat Whisper; unverified             | unverified                                               | one locale per session; no translation                           | OS API, macOS-only; Swift sidecar                      |
| **Voxtral Realtime** (Mistral)                 | candidate | 13, including EN and ES          | **native streaming**, < 500 ms (published)            | GPU; Mac runtime maturity unknown | ~8 GB bf16, ~2.5–3 GB 4-bit (estimated, ~4B params) | est. 3–8 GB                                                                 | unknown             | unknown on Mac                              | "on par with Whisper" at 480 ms delay (published)       | not broken out                                           | unknown                                                          | Apache-2.0; highest integration risk                   |
| Canary-Qwen 2.5B                               | excluded  | English only                     | no                                                    | GPU                               | —                                                   | —                                                                           | —                   | —                                           | top of the Open ASR leaderboard, 5.63 % avg (published) | —                                                        | —                                                                | excluded: no Spanish                                   |

Reading of the table:

- On accuracy alone, Whisper is not obviously worse than the candidates. It is
  roughly equal or better in Spanish on FLEURS. The observed problems come from
  **segmentation, silence handling and language choice** around Whisper.
- Parakeet and SpeechAnalyzer would move transcription to the Neural Engine and
  leave the GPU to the LLM. Today both engines share the GPU.
- **Correction to `docs/learning/2026-09-16-flit-latency-analysis.md`:** "no
  streaming model covers Spanish" held only inside sherpa-onnx's catalog.
  Voxtral Realtime (Spanish, native streaming) and FluidAudio's streaming
  Parakeet v3 (claimed) change that. Both still need verification on this
  hardware.

## 9. Local reasoning options — the effect on this machine (measured)

All four models were run on the same M5 Pro, standalone `llama-server` b10865,
`-c 8192`, warm page cache, with `--reasoning off`. The prompt was the same
realistic Ask: a bilingual transcript plus a Spanish question asking for three
bullets. RAM is resident set size, including mapped weights; `footprint` alone
undercounts memory-mapped weights and was misleading in an earlier draft.

| Model                       | Tier       | Disk    | RAM (RSS)  | Load (warm) | Realistic Ask (total) | Prompt speed | Generation | Answer (n=1)                                      |
| --------------------------- | ---------- | ------- | ---------- | ----------- | --------------------- | ------------ | ---------- | ------------------------------------------------- |
| Qwen3.5 2B Q4_K_M           | low        | 1.40 GB | **1.7 GB** | 0.9 s       | **1.5 s**             | 2,258 tok/s  | 68 tok/s   | correct, concise                                  |
| **Qwen3.5 4B Q4_K_M**       | **medium** | 3.01 GB | **3.6 GB** | 1.5 s       | **3.7 s**             | 906 tok/s    | 32 tok/s   | correct, concise                                  |
| Qwen3.5 9B Q4_K_M           | high       | 6.17 GB | **5.3 GB** | 2.6 s       | **6.4 s**             | 502 tok/s    | 18 tok/s   | correct, concise                                  |
| Phi-3.5 Mini Q4_K_M (prior) | —          | 2.39 GB | **5.3 GB** | 1.4 s       | 10.0 s                | 927 tok/s    | 31 tok/s   | rambled, restated the question, invented a detail |

Findings:

- **Phi's memory was mostly KV cache.** It has no grouped-query attention, so an
  8K context costs ~3 GB on top of the weights. Qwen3.5's hybrid attention keeps
  that small, so the 4B uses less memory than Phi.
- **Thinking must be off.** With the runtime's default (`--reasoning auto`),
  every Qwen tier spent the whole token budget on hidden reasoning and returned
  an empty answer. This would have broken the app, which streams answers only.
- Qwen's tokenizer used 1,836 tokens where Phi used 2,253 for the same
  transcript, so the 8K context fits about 20 % more conversation.
- **Through the built app,** the local Electron E2E Ask with the 4B took 8.6 s
  including app launch and teardown. The earlier Phi run took about 29 s.
- Gemma 4 E4B was not measured. It remains a published-only alternative.

**Plain effect on this machine:** the 4B is lighter and about 2.7× faster than
Phi, and answered better. The 9B uses the same memory as Phi did, answers in
about two thirds of Phi's time, and competes with Whisper for the GPU during a
call. The 2B fits an 8 GB laptop with Whisper: 1.7 + 1.7 GB, plus the app. The
owner adopted these as low/medium/high tiers, with the 4B as default (ADR-0015,
branch `feat/qwen-model-tiers`).

## 10. Deferred: audio noise reduction

The owner has asked to address this later. Candidates to evaluate then:

- Apple's voice-processing I/O (echo cancellation and noise suppression on the
  microphone);
- RNNoise or DeepFilterNet before the VAD;
- neural VAD (§4);
- per-channel noise-floor tracking;
- echo suppression, which already exists as the `echo` flag, re-validated on the
  "both" audio mode.

## 11. Open decisions and suggested experiment order

1. **Language control:** keep the English lock, add the Spanish switch (§3), per
   channel or global, and decide whether bounded auto is worth its cost.
2. **Silence handling first:** neural VAD (whisper-server `--vad` or our own)
   plus a fix for the inert no-speech filter. Measure on real recordings; the
   §5 rejection of duration cutoffs stands.
3. **Vocabulary prompt** per profile (§6), evaluated against prompt-induced
   hallucination.
4. **Real-human fixture set** of the owner in English and Spanish: short
   replies, names, numbers and both channels. It is a prerequisite for comparing
   engines, and matches step 2 of the Flit analysis.
5. **Engine bake-off** on that fixture: Whisper turbo (with the fixes above),
   Parakeet v3 via FluidAudio, and SpeechAnalyzer. Record accuracy, latency,
   memory, and ANE/GPU contention while Qwen runs.
6. **LLM swap:** done for the measurement (§9) and adopted as tiers. Still to
   confirm on the owner's own
   questions.

## Sources

- Measurements: this session. The benchmark scripts are committed at
  [`apps/desktop/scripts/bench/README.md`](../../apps/desktop/scripts/bench/README.md)
  (WAV clips are not committed; the README covers regenerating them).
- [Open ASR Leaderboard](https://huggingface.co/blog/open-asr-leaderboard) and
  [paper](https://arxiv.org/html/2510.06961v1)
- [Canary-1B-v2 and Parakeet-TDT-0.6B-v3 paper](https://arxiv.org/pdf/2509.14128)
- [FluidAudio](https://github.com/FluidInference/FluidAudio) ·
  [parakeet-tdt-0.6b-v3-coreml](https://huggingface.co/FluidInference/parakeet-tdt-0.6b-v3-coreml)
- [Parakeet v3 vs Whisper large-v3 (LoroNote)](https://loronote.com/en/blog/parakeet-v3-vs-whisper-large-v3)
- [Voxtral Transcribe 2 / Realtime (Mistral)](https://mistral.ai/news/voxtral-transcribe-2/) ·
  [paper](https://arxiv.org/html/2602.11298v2)
- [Apple transcription APIs vs Whisper (MacRumors)](https://www.macrumors.com/2025/06/18/apple-transcription-api-faster-than-whisper/) ·
  [Argmax on SpeechAnalyzer](https://www.argmaxinc.com/blog/apple-and-argmax)
- [Qwen3.5 local guide (Unsloth)](https://unsloth.ai/docs/models/qwen3.5) ·
  [Qwen3.5-9B Q4_K_M GGUF](https://huggingface.co/jc-builds/Qwen3.5-9B-Q4_K_M-GGUF)
- [Best local LLMs 2026 (PromptQuorum)](https://www.promptquorum.com/local-llms/best-local-llms-2026)

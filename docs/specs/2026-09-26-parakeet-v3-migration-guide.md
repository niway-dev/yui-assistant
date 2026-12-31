# Parakeet v3 migration guide (pre-implementation)

> **Also note (checked 2026-10-16):** ADR-0025 later removed Whisper entirely, so the guide's
> Whisper comparison, fallback and rollback paths no longer have anything to fall back to. Parakeet
> v3 is the only engine. Current description:
> `apps/documentation/src/content/docs/desktop/transcription-engines.mdx`.

> **Status: superseded where it differs from ADR-0022** (filed 2026-09-27). This guide was written
> before the repository was inspected. The migration it describes was then implemented on
> `feat/parakeet-v3-multilingual-stt` and recorded in
> [ADR-0022](../adr/0022-parakeet-v3-multilingual-checkpoint.md), with the benchmark in
> [docs/learning/2026-09-26-parakeet-v3-vs-whisper.md](../learning/2026-09-26-parakeet-v3-vs-whisper.md).
> Where they disagree, the ADR wins:
>
> - The guide keeps v2 as the English engine and promotes v3 per language behind opt-in flags.
>   The owner decided instead that Parakeet runs v3 for every language; v3 installs beside v2.
> - The guide's promotion gates (≥200 clips, a 500-segment soak, 20 load/unload cycles, rollback
>   drill) were not run as written; the ADR records what was measured instead.
>
> Still useful here: the WebSocket framing (§5.3), the loopback-listener check (§3.4), the model
> lifecycle states (§4), and the benchmark corpus design (§7).

# Invisible Assistant: migrate Parakeet English STT to English + Spanish

Technical implementation guide for Cristian · Sources checked 2026-09-26

## 1. Decision and scope

Adopt **NVIDIA `parakeet-tdt-0.6b-v3`**, using the **k2-fsa sherpa-onnx INT8 ONNX export**, as a candidate for English, Spanish, and mixed dictation. Keep the existing native `sherpa-onnx-offline-websocket-server` architecture. Use **sherpa-onnx v1.13.8** as the pinned runtime candidate verified for this guide.

NVIDIA identifies v3 as the current version of this model. It has 600 million parameters, supports 25 languages including English and Spanish, accepts mono 16 kHz audio, and produces punctuation and capitalization. Its license is CC BY 4.0; preserve attribution in distributed model notices. This is speech recognition, not a request to translate Spanish into English. [NVIDIA model card](https://huggingface.co/nvidia/parakeet-tdt-0.6b-v3)

The existing v2 checkpoint is English-only. A locale setting cannot add Spanish to its weights. Replace the complete model bundle, including its tokenizer; do not combine v3's encoder with v2's decoder, joiner, or tokens. The supported export is `sherpa-onnx-nemo-parakeet-tdt-0.6b-v3-int8`, configured as `nemo_transducer`. [Official sherpa-onnx model documentation](https://k2-fsa.github.io/sherpa/onnx/pretrained_models/offline-transducer/nemo-transducer-models.html)

**Do not remove Whisper yet.** Multilingual support makes v3 eligible to replace the Spanish path; it does not establish superiority on Cristian's accent, microphone, Spanglish, names, or technical vocabulary. Promote Spanish only after a paired benchmark against the exact Whisper model and runtime currently used. Validate English against v2 separately. A successful result can consolidate both languages on one resident model, but that is a measured outcome rather than an assumption.

This deliverable is an implementation guide, not a repository patch. The repository was not supplied or inspected. File names below come from the referenced conversation's attached architecture audit; resolve their current locations before editing. The audit contains clipped passages, so unspecified values are deliberately left for inspection.

## 2. Architecture to preserve

The referenced audit describes this current path:

```text
Renderer microphone (device commonly supplies 48 kHz)
  → AudioContext resampling to 16 kHz
  → pcm-tap: mono float32, 320 samples / 20 ms
  → RMS VAD: 250 ms pre-roll, 560 ms silence, 12 s maximum
  → transcription.submitSegment IPC
  → main process: encodeWav16
  → sherpa-transcription.ts: WAV back to float32
  → one WebSocket per segment
  → native sherpa-onnx offline server / Parakeet
  → final JSON result → app transcript pipeline
```

`transcription/sherpa-process.ts` owns the child process; `sherpa-transcription.ts` handles transport. Whisper uses a separate HTTP sidecar. Python is used for benchmarks, not application execution. `packages/overlay-core` is host-neutral, with an existing test prohibiting Electron dependencies. The current model loads once per session, not once per segment.

Keep all of that for the first model comparison. In particular:

- A WebSocket transport does not make this recognizer a native streaming model. The current path decodes completed VAD segments; UI results arrive incrementally because segments arrive over time.
- Keep the 12-second cap and existing endpointing initially. Do not import long-audio capacity claims from GPU/NeMo examples into the Mac sidecar.
- Preserve the current PCM/WAV conversion initially to avoid confounding the model comparison. Remove the redundant round-trip in a separate change after parity tests.
- Do not combine this migration with Electron → Tauri, in-process inference, a new VAD, or microphone-processing changes.

The audit reported v2 startup of roughly 0.72–1.20 seconds and memory around 533 MB loaded, 846 MB after decoding, with a 1.21 GB peak in a spike. These are historical measurements from the conversation, **not v3 estimates or measurements on this task**. Some latency samples used synthetic tones; use real speech for acceptance.

## 3. macOS arm64 installation and download

### 3.1 Native runtime: primary path

Run the following sections in the same terminal. They create an isolated evaluation directory beneath the current directory and do not overwrite the app's working installation. Use a native Apple Silicon terminal; `uname -m` must report `arm64`.

The official v1.13.8 release contains an arm64 shared-runtime archive with executables. Use the full archive, not the similarly named `-lib` archive. The URL and SHA-256 below are taken from its release asset listing. [Official release assets](https://github.com/k2-fsa/sherpa-onnx/releases/expanded_assets/v1.13.8)

```bash
set -euo pipefail
test "$(uname -m)" = arm64

mkdir -p work/parakeet-v3-eval
cd work/parakeet-v3-eval
STT_EVAL_ROOT="$PWD"

STT_RUNTIME_ARCHIVE="sherpa-onnx-v1.13.8-osx-arm64-shared.tar.bz2"
curl --fail --location --retry 3 \
  "https://github.com/k2-fsa/sherpa-onnx/releases/download/v1.13.8/$STT_RUNTIME_ARCHIVE" \
  --output "$STT_RUNTIME_ARCHIVE"
printf '%s  %s\n' \
  b10e5c7e2c30ea03de9c442655d14860d9edc475c6251d58a8f5f06e913a1d56 \
  "$STT_RUNTIME_ARCHIVE" | shasum -a 256 -c -
tar -xjf "$STT_RUNTIME_ARCHIVE"

STT_RUNTIME_DIR="$STT_EVAL_ROOT/sherpa-onnx-v1.13.8-osx-arm64-shared"
STT_SERVER="$STT_RUNTIME_DIR/bin/sherpa-onnx-offline-websocket-server"
test -x "$STT_SERVER"
file "$STT_SERVER"
otool -L "$STT_SERVER"
"$STT_SERVER" --help
```

Expected: checksum succeeds, executable exists, architecture includes arm64, and help prints. If extraction layout differs, inspect `tar -tjf "$STT_RUNTIME_ARCHIVE"` and adjust the root directory; do not substitute an unrelated executable. Preserve the distribution's `bin/` and `lib/` arrangement. A copied binary alone may fail to resolve its dynamic libraries.

### 3.2 Model bundle

The following uses macOS `curl` in place of the official documentation's `wget`, with the same official model URL. The documented bundle contains approximately 640 MiB (about 671 MB decimal) of files: encoder ~622 MiB, decoder ~12 MiB, joiner ~6.1 MiB, plus tokens and test audio. This is extracted storage, not peak RAM or necessarily the archive download size. [Official model download and file listing](https://k2-fsa.github.io/sherpa/onnx/pretrained_models/offline-transducer/nemo-transducer-models.html#sherpa-onnx-nemo-parakeet-tdt-0-6b-v3-int8-25-european-languages)

```bash
cd "$STT_EVAL_ROOT"
STT_MODEL_NAME="sherpa-onnx-nemo-parakeet-tdt-0.6b-v3-int8"
curl --fail --location --retry 3 \
  "https://github.com/k2-fsa/sherpa-onnx/releases/download/asr-models/$STT_MODEL_NAME.tar.bz2" \
  --output "$STT_MODEL_NAME.tar.bz2"
tar -xjf "$STT_MODEL_NAME.tar.bz2"
STT_MODEL_DIR="$STT_EVAL_ROOT/$STT_MODEL_NAME"

for STT_FILE in encoder.int8.onnx decoder.int8.onnx joiner.int8.onnx tokens.txt; do
  test -s "$STT_MODEL_DIR/$STT_FILE"
done
du -sh "$STT_MODEL_DIR"
shasum -a 256 "$STT_MODEL_NAME.tar.bz2" > model-archive.sha256
(
  cd "$STT_MODEL_DIR"
  shasum -a 256 encoder.int8.onnx decoder.int8.onnx joiner.int8.onnx tokens.txt
) > model-files.sha256
```

These locally generated hashes record the downloaded artifact; they are not independent proof of publisher authenticity. Before product rollout, review the downloaded bundle, freeze its hashes in the application's model manifest, and verify future downloads against that approved manifest. Keep the previous bundle until rollback has been exercised. Store all four model files as one versioned unit.

### 3.3 File transcription smoke test

```bash
"$STT_RUNTIME_DIR/bin/sherpa-onnx-offline" \
  --encoder="$STT_MODEL_DIR/encoder.int8.onnx" \
  --decoder="$STT_MODEL_DIR/decoder.int8.onnx" \
  --joiner="$STT_MODEL_DIR/joiner.int8.onnx" \
  --tokens="$STT_MODEL_DIR/tokens.txt" \
  --model-type=nemo_transducer \
  --num-threads=2 \
  "$STT_MODEL_DIR/test_wavs/en.wav"
```

Expect intelligible English text without model-load errors. Repeat with a human-recorded Spanish WAV that has a checked reference transcript. Use **16 kHz, mono, signed PCM16 WAV** fixtures for this project. A successful English sample alone does not validate the migration.

### 3.4 Launch the existing type of sidecar

Use a spare evaluation port, then have the existing adapter target that port. These arguments follow the official server CLI; values controlling concurrency below are conservative evaluation choices. CLI options use `--key=value`. [Server documentation](https://k2-fsa.github.io/sherpa/onnx/websocket/offline-websocket.html)

```bash
"$STT_SERVER" \
  --port=6006 \
  --encoder="$STT_MODEL_DIR/encoder.int8.onnx" \
  --decoder="$STT_MODEL_DIR/decoder.int8.onnx" \
  --joiner="$STT_MODEL_DIR/joiner.int8.onnx" \
  --tokens="$STT_MODEL_DIR/tokens.txt" \
  --model-type=nemo_transducer \
  --provider=cpu \
  --decoding-method=greedy_search \
  --num-threads=2 \
  --num-work-threads=1 \
  --max-batch-size=1 \
  --max-utterance-length=15 \
  --log-file="$STT_EVAL_ROOT/parakeet-v3-server.log"
```

The server stays in the foreground. Stop it with Ctrl-C after testing. Do not add `--sample-rate=16000` to this server: the upstream entry point disables that option; sample rate arrives in the audio protocol. [Server entry point](https://github.com/k2-fsa/sherpa-onnx/blob/master/sherpa-onnx/csrc/offline-websocket-server.cc)

**Local-access detail:** upstream currently listens on an IPv4 wildcard address, not exclusively loopback. Connecting to `127.0.0.1` does not change that. Check the pinned build with `lsof -nP -iTCP:6006 -sTCP:LISTEN`. For the shipped sidecar, retain an existing loopback restriction if present or patch the listener to loopback and verify it; do not invent a `--host` flag. This matters because the raw server has no app-level authentication. [Listener implementation](https://github.com/k2-fsa/sherpa-onnx/blob/master/sherpa-onnx/csrc/offline-websocket-server-impl.cc)

### 3.5 Optional Python benchmark environment

Skip this for application execution. Official installation supports CPU wheels on macOS arm64, and PyPI lists v1.13.8 universal2 wheels, including CPython 3.12. With native Python 3.12 already installed:

```bash
cd "$STT_EVAL_ROOT"
python3.12 -m venv .venv
source .venv/bin/activate
python -m pip install --upgrade pip
python -m pip install 'sherpa-onnx==1.13.8' 'sherpa-onnx-bin==1.13.8'
python -c 'import platform, sherpa_onnx; print(platform.machine(), sherpa_onnx.__version__)'
python -m pip freeze > benchmark-requirements.lock.txt
```

Expect `arm64` and `1.13.8`. The official unpinned installation command is `pip install sherpa-onnx sherpa-onnx-bin`; pinning here makes comparisons reproducible. Avoid Rosetta Python and GPU/CUDA packages on this Mac. [Official installation](https://k2-fsa.github.io/sherpa/onnx/python/install.html), [published Python packages](https://pypi.org/project/sherpa-onnx/)

## 4. Runtime and model lifecycle

Use CPU first. Do not promise Metal, MLX, CoreML, or Apple Neural Engine acceleration from the CPU setup above. Measure on Cristian's actual Mac with the usual assistant workload running.

Budget for archive + extraction staging + installed v3 + retained v2/Whisper + runtime libraries. Start with several GB of spare disk for evaluation; measure actual installed totals before setting a download-space requirement. Peak memory includes model sessions, feature tensors, decode buffers, and simultaneous engines. File size is not an RSS estimate. Benchmark with one decode in flight first; increasing workers can change both memory and latency.

Implement model installation separately from inference:

```text
absent → downloading → verifying → installed
                        ↘ failed (active bundle stays intact)

unloaded → loading → ready → decoding → ready → unloading → unloaded
              ↘ failed       ↘ failed/restarting
```

Recommended application policy:

1. Download to a staging directory; verify complete files and approved hashes; atomically publish a versioned directory on the same filesystem.
2. The host injects model paths and process-launch facilities. Shared STT code must not call Electron's `app.getPath()` or access the DOM.
3. Preserve per-session loading in the initial comparison. Readiness means a successful load and decode probe, not just an open port. Add a bounded startup timeout and include stderr in actionable errors.
4. After parity is established, separately evaluate prewarming and retaining the model for five idle minutes. Treat five minutes as a starting policy to measure, not a library default.
5. Coalesce concurrent load requests. Never spawn a server per segment. Track active users and queued requests before unloading.
6. On model switch, drain or cancel the old generation. Tag requests with session and generation IDs so a late result cannot enter the new session.
7. Keep queues bounded; expose overload instead of silently dropping speech. On quit, release sockets and terminate the child; enforce a bounded termination timeout.
8. Test renderer reload, sleep/wake, device changes, process crash, corrupt files, and a occupied port. Capture and model lifetime must remain separate.

For distribution, bundle the native executable and its required libraries with the app's existing signing/notarization workflow; keep downloadable models in the host-provided data directory. Validate library resolution in the packaged app on a clean Mac account. Do not ship a dependency on the developer's Python environment or Homebrew directories.

## 5. Code and configuration changes

### 5.1 Find and update these responsibilities

| Area from the audit                                        | Required change                                                                                                                             |
| ---------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| Model catalog/download manager; locate actual file         | Add a distinct v3 INT8 entry with URL, hashes, filenames, license, supported languages and tested runtime version. Preserve v2.             |
| `transcription/sherpa-process.ts`                          | Accept the selected complete model bundle; build argument arrays without a shell; surface version/readiness/failure; retain native sidecar. |
| `sherpa-transcription.ts`                                  | Preserve framing; normalize final results; attach model identity; do not assume language is English or synthesize confidence.               |
| `engines.ts` / `TranscriptionPort` / `TranscriptionEngine` | Keep caller-facing abstraction host-neutral; add explicit language preference and model identity without importing Electron.                |
| `overlay-core/vad.ts` and capture pipeline                 | Keep settings unchanged for phase one; explicitly flush residual speech at stop.                                                            |
| Settings and persisted configuration                       | Add opt-in v3 selection, preserve old settings, and support independent English/Spanish promotion flags.                                    |
| Transcript/history output                                  | Record engine, model, runtime, language preference and actual detected-language provenance separately. Preserve raw recognition text.       |

Proposed **application configuration**, not sherpa CLI keys and not a claim that this schema already exists:

```json
{
  "stt": {
    "candidateModel": "parakeet-tdt-0.6b-v3-int8",
    "runtimeVersion": "1.13.8",
    "languagePreference": "auto",
    "provider": "cpu",
    "inferenceThreads": 2,
    "maxConcurrentSegments": 1,
    "promoteEnglish": false,
    "promoteSpanish": false,
    "retainPreviousModels": true
  }
}
```

Resolve paths from the model registry, not model-name substring replacement. Record the exact current Whisper model, quantization, runtime, arguments and language behavior before changing defaults. Never let an existing `parakeet` preference silently switch weights during migration; keep the old entry and introduce a versioned candidate.

### 5.2 Host-neutral contract

The following is a proposed TypeScript contract to adapt to the existing ports. It describes application concerns, not the native server's JSON format:

```ts
type LanguagePreference = "auto" | "en" | "es";

interface PcmAudio {
  sampleRate: 16000;
  samples: Float32Array; // finite, normalized [-1, 1], mono
}

interface Transcript {
  requestId: string;
  text: string;
  language?: string; // absent if not established; never copy preference here
  languageSource?: "engine" | "external-lid";
  requestedLanguage: LanguagePreference;
  engine: { id: "parakeet" | "whisper"; model: string; runtimeVersion: string };
  decodeMs: number;
  segments: Array<{ startMs: number; endMs: number; text: string }>;
}

interface SpeechProvider {
  transcribe(
    audio: PcmAudio,
    options: { requestId: string; language: LanguagePreference; signal?: AbortSignal },
  ): Promise<Transcript>;
}

interface ModelRuntime {
  ensureLoaded(modelId: string): Promise<void>;
  unload(): Promise<void>;
}
```

Capture owns microphone start/stop; `ModelRuntime` owns inference lifecycle. Provide paths, logging, clock, socket client and process launcher through the host. Electron now and Rust/Tauri later can implement the same conceptual boundary without replacing recognition.

If word timing is not validated, return the known VAD segment boundaries and label them as capture boundaries in the implementation. Do not convert tokenizer timestamps into purported word alignments without testing. Measure `decodeMs` consistently; keep queue, socket, endpointing, startup and UI latency as separate metrics.

### 5.3 PCM and WebSocket framing

Upstream expects a binary header followed by float32 audio. On macOS arm64 use little-endian encoding:

| Offset   | Value                                                    |
| -------- | -------------------------------------------------------- |
| 0–3      | signed 32-bit sample rate: 16000                         |
| 4–7      | signed 32-bit **audio byte count**, `samples.length * 4` |
| 8 onward | normalized float32 PCM; no WAV header                    |

Send the header as the first binary message, followed by audio in the existing 10 KiB chunks. The byte count excludes the eight-byte header. Completion occurs when all declared bytes arrive. Wait for the final JSON before closing; `Done` requests connection closure, not end-of-utterance decoding. Keep one connection per segment for this migration. [Upstream protocol implementation](https://github.com/k2-fsa/sherpa-onnx/blob/master/sherpa-onnx/csrc/offline-websocket-server-impl.cc)

Add a golden protocol fixture: one second = 16,000 float samples = 64,000 audio bytes. Verify the header, byte order, chunk boundaries and final sample. Reject empty, oversized, NaN/Infinity, or non-16-kHz input at the application boundary. Apply backpressure, timeouts and cancellation; do not retry after a final result has already been committed.

After the v3 comparison passes, pass the existing float32 buffer directly from capture to the adapter and retain WAV encoding only where a provider requires it. Check that removing PCM16 quantization does not change amplitude, duration or channel layout.

## 6. Language detection and selection

Use automatic multilingual recognition in Parakeet v3. NVIDIA documents automatic language handling, but that does not imply an application-visible, reliable language classification for every segment. The sherpa transducer API has no equivalent to Whisper's language argument; its official v3 output example has an empty `lang`. Do not pass `--language=es`, Whisper-specific options, or `language="es"` to the Parakeet transducer and expect constrained decoding. [NVIDIA model card](https://huggingface.co/nvidia/parakeet-tdt-0.6b-v3), [transducer API](https://github.com/k2-fsa/sherpa-onnx/blob/master/sherpa-onnx/python/sherpa_onnx/offline_recognizer.py), [v3 output example](https://k2-fsa.github.io/sherpa/onnx/pretrained_models/offline-transducer/nemo-transducer-models.html)

Implement the following product semantics:

| Selection    | Candidate Parakeet behavior                                      | Baseline/rollback behavior                                                                      |
| ------------ | ---------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| Auto / mixed | One v3 model transcribes the utterance as spoken                 | Use the known multilingual Whisper configuration; never route unknown speech to English-only v2 |
| English      | Preference used for routing and evaluation; v3 remains automatic | Existing v2 English path                                                                        |
| Spanish      | Preference used for routing and evaluation; v3 remains automatic | Existing multilingual Whisper Spanish path                                                      |

Before promotion, retain current routing for existing users. Only explicit candidate testing should override it. After per-language gates pass, route the corresponding preference to v3. Promote Auto/mixed only after its own Spanglish tests pass.

If a user needs actual forced-language decoding, use a backend that implements it and explain that option honestly. Do not label Parakeet's preference as a guaranteed language lock. Never use UI locale as evidence of spoken language.

Leave `Transcript.language` absent when unavailable. If language metadata becomes necessary, add a separate evaluated language-ID stage with provenance and an unknown/mixed outcome. Short phrases such as “OK”, product names, and code are poor classification inputs. Do not make a post-transcription language guess trigger endless retranscriptions. A single utterance can contain both languages.

Do not run Whisper for every segment solely to label its language: that undermines the resource benefit. Permit an explicit “retry with Whisper” action during evaluation. Empty or suspicious text is not a calibrated confidence score; only use quality-based automatic fallback after designing and testing a detector. Keep raw recognition separate from optional terminology correction or LLM cleanup.

## 7. Benchmark plan and promotion gates

These are proposed project acceptance criteria, not performance claims from NVIDIA or sherpa-onnx. Freeze them before looking at results.

### Corpus

Build at least 200 manually checked clips, with 50 each in English, Spanish, Spanglish and technical dictation. Include Cristian's voice prominently, then other relevant accents. Record real microphone audio; do not make synthetic speech the acceptance corpus. Keep a small development set for tuning and a separate held-out acceptance set.

| Group     | Required examples and failure checks                                                                                                            |
| --------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| English   | Conversational speech, accented English, contractions, questions, negation, short commands                                                      |
| Spanish   | Peruvian/Latin American speech, ñ and accents, questions, numbers, dates, currencies, names and locations                                       |
| Spanglish | Switch mid-sentence and at VAD boundaries; Spanish grammar with English nouns; English grammar with Spanish names                               |
| Technical | Rust, Tauri, Cloudflare Workers, WebSocket, sherpa-onnx, Parakeet, PostgreSQL, GitHub, API, PR, UUID; acronyms, versions and spoken identifiers |

Example prompts: “Mañana revisamos el pull request de Tauri”; “Deploy the Worker y luego revisa los logs”; “No borres la tabla de producción”; “La versión es uno punto trece punto ocho”. Score preservation of meaning separately from exact formatting of spoken code.

Include 1–2, 5, and 12-second clips; speech continuing across 12 seconds; a 60-second recording split by the real VAD; silence, keyboard noise, music, soft voice, clipping, interrupted words, long pauses, internal mic and headset. Test numbers and negation as critical terms. Do not count silence WER as a useful metric; count false transcripts instead.

### Controlled runs

Compare three pinned configurations: v2 English, the actual existing Whisper baseline, and v3 INT8. Run all on identical audio with identical VAD boundaries. Use v2 only for the English comparison; it is not a meaningful Spanish baseline. First replay stored segments to isolate ASR, then run the complete capture/UI pipeline.

Record Mac model, RAM, macOS, power mode, microphone, processing constraints, runtime/model hashes, thread counts, model-load state and competing workloads. Run models serially for latency measurement to avoid contention. Use several repetitions, randomize order, and separate cold launches from warmed decoding.

Measure:

- Normalized WER per group and overall, with a documented normalization rule. Do not translate mixed-language references. Report raw-text punctuation, capitalization and accent handling separately.
- Technical-term and critical-token accuracy, especially negation, numbers, names and identifiers; retain error examples for human review.
- p50/p95 decode time, real-time factor (`decode seconds / audio seconds`), and end-of-speech-to-final-text time. Separately report stop-to-final latency and VAD's silence delay.
- Cold readiness time, first decode, warm decode, peak and steady memory, idle CPU, sustained CPU/thermal behavior, and battery impact where practical.
- False text during silence, missing words at cuts, duplicated text, ordering errors, crashes, timeouts, failed loads and cancellation leaks.

### Suggested gates

| Gate            | Acceptance criterion                                                                                                                   |
| --------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| English quality | v3 normalized WER no more than 1 percentage point worse than v2 on held-out English                                                    |
| Spanish quality | v3 WER no worse than current Whisper; inspect paired failures rather than only averages                                                |
| Mixed/technical | No worse than Whisper on each relevant group; critical-token accuracy does not regress                                                 |
| Meaning         | No newly observed systematic loss of negation or corruption of important numbers/names                                                 |
| Responsiveness  | Warm p95 end-to-final latency no worse than baseline; sustained RTF below 1                                                            |
| Resources       | Fits a written memory/CPU budget for the actual Mac and usual concurrent apps, without unacceptable pressure or thermal slowdown       |
| Reliability     | Zero lost/duplicated committed segments in a 500-segment soak and 20 load/unload cycles; all fault-injection cases recover predictably |

If results are close or corpus uncertainty is large, collect more held-out speech before changing defaults. If Spanish improves but English regresses, keep separate routing. If neither quality nor resource/latency results justify the change, retain Whisper for Spanish.

Suggested benchmark result columns:

```text
clip_id, group, reference, engine, model_hash, runtime_version,
language_preference, audio_ms, cold_start_ms, queue_ms, decode_ms,
end_to_final_ms, peak_memory_mb, transcript, wer, critical_term_errors,
timeout, crash, notes
```

## 8. Rollout and rollback

### Rollout

1. **Inventory:** record baseline settings and model/runtime manifests. Save representative audio with consent and checked transcripts. Confirm exact file locations and the packaged runtime.
2. **Isolated smoke test:** install the candidate beside the baseline; prove native arm64 execution, English and Spanish recognition, and protocol compatibility. Keep existing defaults.
3. **Replay benchmark:** compare stored segments and complete capture runs. Do not change VAD or microphone processing during the comparison.
4. **Personal opt-in:** enable v3 for Cristian, retaining manual Whisper retry. If collecting shadow outputs, do not append or inject both results, and do not use concurrent shadow work for fair latency measurement.
5. **Independent promotion:** enable Spanish, English, and Auto/mixed only as each gate passes. Persist the decision and tested manifest, not just an unversioned engine name.
6. **Lifecycle optimization:** evaluate warm residency and direct PCM separately. Recheck relevant quality and resource gates after each change.
7. **Cleanup later:** retain the previous runtime/model and Whisper through at least one release cycle and a successful rollback drill. Remove only after a separate decision.

### Rollback procedure

Trigger rollback on reproducible quality regression, memory pressure, lost/duplicated text, repeated crashes, failed model verification, or a runtime/package incompatibility.

1. Stop accepting new requests for the candidate generation. Drain or cancel its queue; do not discard user audio silently.
2. Restore the saved routing configuration: v2 for explicit English, multilingual Whisper for Spanish and Auto/mixed. Restore the **previous runtime plus its model bundle** if runtime compatibility is implicated.
3. Stop v3 and confirm it releases memory. Start the selected baseline and pass a readiness decode.
4. Reprocess only uncommitted segments retained under the existing audio-retention policy. Use request IDs to prevent duplicate commits. If audio no longer exists, report that retry requires a new recording.
5. Verify one English and one Spanish clip through the full UI flow. Existing committed transcripts remain intact; any user-requested retranscription is an explicit revision.
6. Disable automatic re-promotion of the failing bundle. Keep diagnostic versions, timings and failure reasons; audio/text retention remains opt-in and bounded.

Rollback must work without downloading models. If Whisper is not installed or ready, show an explicit pending/unavailable state; never silently send Spanish to v2 or upload audio to a cloud provider.

## 9. Exact implementation checklist

- [ ] Locate `engines.ts`, `sherpa-process.ts`, `sherpa-transcription.ts`, VAD, model registry, download manager, settings migration and release packaging.
- [ ] Record existing v2, Whisper and sherpa versions, hashes, arguments, routing and resource measurements.
- [ ] Verify the native v1.13.8 archive hash and arm64 architecture; preserve required libraries.
- [ ] Download all four v3 model files as a versioned bundle; review and freeze hashes and attribution.
- [ ] Add staged, verified installation that cannot corrupt the active bundle on interruption or disk exhaustion.
- [ ] Add a distinct v3 model ID and opt-in selection without silently changing existing preferences.
- [ ] Keep `nemo_transducer`, CPU execution, greedy decoding and bounded concurrency; pass the full v3 bundle.
- [ ] Smoke-test English and a manually checked Spanish fixture with the native executable.
- [ ] Verify the actual listening interface and enforce local-only access for the shipped server.
- [ ] Preserve the WebSocket header: 16000 Hz and float32 **byte count**; validate with the 64,000-byte one-second fixture.
- [ ] Keep the 20 ms capture frames and initial VAD settings; verify final flush and max-duration cuts.
- [ ] Add timeout, cancellation, queue bounds, request ordering and duplicate-commit protection.
- [ ] Report model/runtime identity; distinguish language preference from detected language; do not fabricate language/confidence/timing.
- [ ] Implement model readiness, coalesced loading, generation-aware switching and bounded shutdown independently of capture.
- [ ] Preserve the host-neutral port and its no-Electron dependency check.
- [ ] Define and label Auto/English/Spanish semantics; never treat Parakeet selection as forced decoding.
- [ ] Build the held-out English/Spanish/Spanglish/technical corpus with critical-token annotations.
- [ ] Run paired quality and serial cold/warm performance benchmarks, then full-pipeline tests.
- [ ] Exercise missing/corrupt files, interrupted download, full disk, occupied port, crashed sidecar, cancellation, sleep/wake and renderer reload.
- [ ] Run the 500-segment soak and 20 lifecycle cycles; verify zero lost or duplicate commits.
- [ ] Test native libraries, signing/notarization and model paths in the packaged macOS app.
- [ ] Review promotion gates for each language group and keep failing groups on baseline.
- [ ] Perform an offline rollback drill restoring both runtime and model manifests.
- [ ] Only then consider direct PCM, warm residency, VAD tuning or microphone-processing changes as separately measured work.

## 10. Verification status and handoff

**What this guide provides:** a migration design that keeps the current sidecar and adds a versioned multilingual candidate, with independent language promotion and an offline rollback path.

**What changes now:** documentation only. Nothing has been installed into Invisible Assistant, and no defaults or source code were changed.

**Verified from official sources:** NVIDIA model identity/languages/input/license; k2-fsa's compatible export, download URL and filenames; native v1.13.8 macOS arm64 release asset and published checksum; Python installation support; WebSocket framing and CLI behavior. Source pages may change; freeze the chosen source tag and artifact hashes in the implementation.

**Verify it yourself:** follow section 3, then send the same checked English and Spanish clips through the existing adapter. Confirm correct text, the recorded v3 identity, final-result delivery, and stable teardown. Then follow sections 7 and 8 before promoting anything. A downloaded model or a successful English sample is insufficient evidence of Spanish quality.

**Not verified in this task:** archive extraction or executable launch on this machine, actual inference, the current repository implementation, v3 memory/latency, Whisper parity, forced language behavior in other runtimes, or signed application packaging. The commands were checked against official documentation and release listings, not executed as an installation. Benchmark results must be filled in during implementation.

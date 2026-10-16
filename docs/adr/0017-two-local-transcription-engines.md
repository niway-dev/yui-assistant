# ADR 0017 — Two local transcription engines, chosen per session

- **Status:** accepted by the product owner (2026-09-22, "integrar parakeet de
  manera nativa… mantenemos ambos… en el home con un switch"); implemented on
  `feat/transcription-engine-choice`.
- **Date:** 2026-09-22
- **Status update (2026-10-16):** superseded by ADR-0025; only one engine (Parakeet) exists in code.
- **Amended by:** ADR-0022 — the engine now installs the v3 multilingual
  checkpoint, so "English only" below describes v2, not what ships.
- **Superseded 2026-09-28 by [ADR-0025](./0025-one-transcription-engine.md).**
  The second engine is removed: v3 covers 25 languages (ADR-0022) and measured
  better than Whisper in both languages tested, and ADR-0023 gave this engine a
  speech gate of its own. The `TranscriptionEngine` interface this ADR
  introduced stays.

## Context

The app transcribes with whisper.cpp `large-v3-turbo`. A spike measured
Parakeet TDT 0.6B v2 against it on identical segments
(`docs/learning/2026-09-22-streaming-stt-spike.md`):

|                                   | Whisper large-v3-turbo | Parakeet TDT 0.6B v2            |
| --------------------------------- | ---------------------- | ------------------------------- |
| WER, LibriSpeech test-clean (300) | 3.60%                  | **1.73%**                       |
| Latency p50 / p95 per segment     | 950 / 1224 ms          | **195 / 544 ms**                |
| With Qwen generating, p50         | 1472 ms                | **195 ms**                      |
| Peak RSS                          | 1.65 GB                | **1.21 GB**                     |
| Weights                           | 1.62 GB                | **0.63 GB**                     |
| Hardware                          | GPU (Metal)            | CPU only                        |
| Languages                         | 99                     | **English only** (v3 covers 25) |
| Per-token confidence              | no                     | **yes**                         |

Parakeet is better at almost everything and worse at the one thing that cannot
be worked around: it hears English only. The app is locked to English today
(`TRANSCRIPTION_LANGUAGE`), but Spanish is the owner's own second language and
is expected.

The spike also settled how it can run at all: `sherpa-onnx-node` throws
`External buffers are not allowed` inside Electron 44.1.1, and `utilityProcess`
runs the same Node, so the engine must be a child process — which is exactly
how whisper-server already runs.

## Decision

- **Keep both**, as two values on the existing transcription axis (D14):
  `TRANSCRIPTION_MODES` becomes `local-whisper | local-parakeet | gemini-live`.
  Whisper stays the default.
- **One engine _and model_ per session, as a single choice.** Home lists every
  engine-and-model pair in one control (`TRANSCRIPTION_OPTIONS`); Settings
  holds the default a new session inherits. "Whisper" alone does not say
  whether the session hears 99 languages or only English — `small.en` and
  `large-v3-turbo` differ on exactly that, and by 1.1 GB — so splitting engine
  and model across two controls would let a person pick a combination whose
  consequences they never saw. `SessionSettings.transcriptionModelId` freezes
  the model the way `localReasoningModelId` freezes the reasoning one, and
  both are captured at `TranscriptionService.start()`.
- **Each option states catalog facts**: size on disk and language coverage.
  Never "better", never "recommended".
- **The spoken-language row follows the chosen model.** With an English-only
  model it says so, naming the model — otherwise the app's language lock would
  read as a limitation of the app when it is the model's.
- **Both engines behind one adapter shape** (`main/transcription/engines.ts`):
  `locate`, `startProcess`, `createPort`, `cleanupOrphans`.
  `transcription-service.ts` holds no knowledge of either engine; it asks for
  the one the session chose. The spike proved this needs no surgery: the
  service file did not change when a second engine was added.
- **`gemini-live` gets no adapter.** Asking for it throws rather than silently
  falling back to a local engine nobody chose.
- **An engine that is not installed is shown and disabled**, with the command
  that installs it. The app cannot fetch a binary itself (ADR-0012 Stage 2), so
  the honest move is to name the gap rather than hide the choice.
- **Every engine start is logged** as `transcription.ready` with its engine and
  model, because which engine ran is otherwise invisible in the transcript —
  and once already cost a session that looked like a test of Parakeet and was
  not.

## Alternatives rejected

- **Replace Whisper outright.** Parakeet v2 is English-only; that would take
  away 99 languages to gain speed, before any Spanish measurement exists.
- **Keep the environment-variable switch** (`INVISIBLE_STT_ENGINE`) from the
  spike. It cannot survive Turbo's strict env mode, and a person cannot be
  asked to restart the app from a specific directory to pick an engine.
- **A single "fast mode" toggle** that changes several things at once. The
  engine is one decision with one consequence; bundling it with segmentation
  would make a regression impossible to attribute.
- **Two controls, one for the engine and one for its model.** Tried first, and
  it produced two rows on Home that each looked like the whole decision. The
  model is the thing with the consequences; the engine is how it runs.
- **Loading sherpa-onnx in-process.** Not available: the addon cannot load in
  Electron at all.

## Consequences

- Two engines to keep working, each with its own runtime, weights and install
  path. `setup-local-sherpa.sh` installs the second one.
- Parakeet's install is not yet checksum-pinned the way Whisper's and Silero's
  are — it downloads a prebuilt release archive. That is a gap this ADR names
  rather than hides, and it must close before any packaged release.
- A session can start on an engine whose runtime vanished after Home drew the
  control; that fails the way a missing Whisper runtime already fails, with the
  setup instructions.
- Parakeet's transcripts spell numbers out ("two point seven point three"),
  where Whisper writes digits. Nothing normalizes this yet.
- The per-token confidence Parakeet returns is parsed and dropped:
  `TranscriptionSegmentResult` has no field for it. Using it (D25's real
  confidence rule) is its own change.

## Non-goals

- Downloading either engine's binaries in-app (ADR-0012 Stage 2).
- Provisional/"grey" captions, which the spike measured and nothing
  implements.
- Changing segmentation: 560 ms of silence and 12 s maximum stay, because
  cutting sooner measurably costs accuracy.
- Spanish. Parakeet v3 would be a separate entry with its own measurement.

## Reopen when

- Spanish is in scope: either Parakeet v3 measures well enough to replace both,
  or Whisper stays for non-English and the default becomes per-language.
- A packaged release needs a checksum-pinned, notarised install path for the
  sherpa-onnx binaries.
- Parakeet proves itself over enough real sessions that keeping two engines
  costs more than it buys.

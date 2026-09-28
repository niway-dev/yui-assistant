# ADR 0025 — One transcription engine: Whisper is removed

- **Status:** accepted by the product owner (2026-09-27, "quita whisper y
  quedemos con parakeet"; reaffirmed after the measured objections below);
  implemented on `refactor/remove-whisper`.
- **Date:** 2026-09-28
- **Supersedes:** ADR-0017's two-engine decision. **Retires:** ADR-0016 (the
  Silero gate lived inside whisper-server). **Depends on:** ADR-0023, which gave
  the remaining engine a speech gate of its own.

## Context

ADR-0017 kept two local engines because Parakeet's v2 checkpoint heard English
only, and Spanish is the owner's second language. ADR-0022 replaced that
checkpoint with v3 (25 languages), and ADR-0023 gave the Parakeet path a speech
gate built from its own per-token confidence, closing the one capability that
had lived only inside whisper-server.

The 2026-09-26 measurement (`docs/learning/2026-09-26-parakeet-v3-vs-whisper.md`)
then removed the last reason to keep Whisper resident:

| Corpus                                | Whisper turbo | Parakeet v3 |
| ------------------------------------- | ------------- | ----------- |
| LibriSpeech, English (5,996 words)    | 3.75%         | **2.45%**   |
| FLEURS, Spanish (paired, 7,889 words) | 6.91%         | **4.54%**   |
| Median latency per segment            | ~1150 ms      | **~230 ms** |

Whisper lost on both languages measured, at roughly three times the latency.

Two objections were raised before this was accepted, and both are recorded
because they are the reasons someone might reopen it:

1. **Whisper's numbers were measured without its Silero gate** (the weights were
   absent on the machine, and the benchmark tool reported `vad=1` while omitting
   the flag). Its 182 Spanish insertions against Parakeet's 39 are where a gate
   would plausibly have helped, so 6.91% is a ceiling on its error rate.
2. **99 languages against 25.** Nothing measured a language outside Parakeet's
   set, where it returns plausible text rather than an error.

The owner accepted both and chose removal, on the grounds that the
implementation is recorded and can be restored.

## Decision

`local-parakeet` is the only local transcription engine. Whisper's engine
adapter, model catalog, download surface and setup script are removed.

1. **A stored `local-whisper` migrates rather than breaking.**
   `migrateTranscriptionMode` maps it to `local-parakeet` and reports where it
   came from. It is deliberately **not** in `TRANSCRIPTION_MODES`, so
   `isTranscriptionMode` rejects it and nothing resolves an engine for it, and
   it **is** in `RETIRED_TRANSCRIPTION_MODES`, so a stored value is recognised
   rather than treated as a corrupt record. Applied in the settings store and at
   the service boundary.
2. **`AppSettings.transcriptionModelId` is removed; `SessionSettings` keeps it.**
   It existed to choose between Whisper checkpoints. Parakeet ships one
   (ADR-0022), so a new session has nothing to record — but sessions recorded
   before this ADR carry a model id, and that is their history.
3. **The label says what it is, the engine is a detail.** The control read
   "Parakeet parakeet-tdt-0.6b-v3", which names the vendor twice and answers a
   question nobody asked. It now reads **"Local model (Parakeet)"**, with the
   checkpoint, size and language coverage in the detail line.
4. **`TranscriptionEngine` stays**, as a one-implementation interface. It is
   what let a checkpoint be swapped and an engine be measured against another
   before being deleted, and it is how a replacement would arrive.
5. **Shared process plumbing is renamed, not deleted.**
   `WhisperProcessHandle` and `findFreePort` move to `engine-process.ts` as
   `EngineProcessHandle`: the sherpa sidecar was importing a type named after
   the engine that replaced it.
6. **The development setup and benchmark follow.** `setup:local` installs
   sherpa-onnx + Parakeet instead of building whisper.cpp; `bench-stt.ts` and
   `smoke-local.ts` drive the engine through `transcriptionEngineFor` rather
   than hardcoded Whisper calls; `stt-bench`'s `whisper` arm and its `--no-vad`
   control are gone.

## Alternatives rejected

- **Keep Whisper for languages outside Parakeet's 25.** The honest version of
  this, and rejected by the owner: it keeps a 1.5 GB download, a second engine
  path and ADR-0016's gate alive for a case that has not occurred. Recorded as
  the reopen condition instead.
- **Route English to the v2 checkpoint.** Disproved rather than doubted: v2 on
  Spanish is 82.18% WER and returns confident half-Spanish, not an error, and
  the engine is fixed for a session's lifetime — so an English-declared session
  would corrupt any Spanish spoken inside it. Fatal for a code-switching owner.
- **Remove `SessionSettings.transcriptionModelId` too.** It would rewrite what
  past sessions recorded.
- **Keep `local-whisper` in `TRANSCRIPTION_MODES` as a no-op.** A mode the type
  system accepts and no engine implements throws at the point of use, which is
  launch.
- **Rename the mode id to `local-model`.** The confusion the owner named is in
  the _label_, which is fixed here. The id is a stored value, so renaming it
  costs a second migration for no user-visible gain. A one-line follow-up if the
  code-level naming starts to matter.

## Consequences

- **~2 GB less to install**: whisper-server, `large-v3-turbo` (1.5 GB) and the
  Silero weights are no longer fetched, and whisper.cpp is no longer compiled —
  which also removes a cmake build from first-run setup.
- The Settings "Transcription model" section is gone; there is nothing to choose.
- **The only speech gate is now the confidence threshold from ADR-0023**,
  calibrated on twelve clips. That is the concentration of risk this ADR
  creates, and the reason ADR-0023's drop logging exists.
- No fallback engine. A Parakeet regression has nothing to switch to, which
  makes `setup-local-sherpa.sh` and the pinned model hashes load-bearing.
- ADR-0016 is retired: its gate cannot run without the process that hosted it.
  Its _finding_ — that an energy VAD is not enough, and that a model's own
  non-speech probability was inert — stays true and is why ADR-0023 exists.
- `e2e/transcription-replay.spec.ts` no longer reads an orphan record file,
  because this engine writes none. It finds the child by the pids that appeared
  since launch, and asserts exactly one did.

## Non-goals

- Bundling the engine into the app (ADR-0024, unimplemented).
- Removing `SessionSettings.transcriptionModelId`, or rewriting session records.
- Renaming the `local-parakeet` mode id.
- Re-measuring Whisper with its gate installed. That would inform a restoration,
  not this removal.

## Reopen when

A language outside Parakeet's 25 has to be transcribed, which nothing in the
product measures today and which Whisper covered. Or if Parakeet regresses with
no fallback to switch to, at which point this ADR's own git history is the
restoration plan: the adapters were deleted in one commit, against a
`TranscriptionEngine` interface that was deliberately left in place.

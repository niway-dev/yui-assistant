# Session handoff

## Goal

Migrate local transcription to Parakeet v3 for Spanish as well as English, give the
engine a speech gate of its own, make the engine benchmark reproducible, and then
remove Whisper entirely.

## Mode

code

## Where we stopped

- Last done: opened **PR #78** (`refactor/remove-whisper` → `main`) removing Whisper:
  81 files, −2,048 lines net. `bun run verify` green. PRs #76 (v3 + confidence gate +
  reproducible bench) and #77 (download-reason fix + ADR-0024) are **already merged**
  into `main`.
- Next: decide where the two untracked docs belong — `docs/backlog/tauri-migration-audit.md`
  and `docs/specs/2026-09-26-parakeet-v3-migration-guide.md`. They were written outside
  this session, were swept into a commit by `git add -A` three times, and were pulled
  back out each time. Either commit them on their own branch or leave them untracked
  deliberately; the user has been asked twice and has not answered.

## Decided

- **Parakeet v3 replaces Whisper entirely** — measured better in both tested languages
  (English 2.45% vs 3.75% on LibriSpeech; Spanish 4.54% vs 6.91% on FLEURS) at ~1/3 the
  latency. Settled; do not reopen.
- **Do not route English to the v2 checkpoint.** v2 on Spanish is 82.18% WER and returns
  confident half-Spanish rather than an error, and the engine is fixed for a session's
  lifetime — fatal for a code-switching user. Settled.
- **A stored `local-whisper` migrates to `local-parakeet`** via `migrateTranscriptionMode`,
  applied in the settings store and at the service boundary. Kept out of
  `TRANSCRIPTION_MODES` and inside `RETIRED_TRANSCRIPTION_MODES` so corruption stays
  distinguishable from a retired decision. Settled.
- **`AppSettings.transcriptionModelId` removed; `SessionSettings` keeps it** — past
  sessions recorded a model id and that is their history. Settled.
- **UI label is "Local model (Parakeet)"**, checkpoint/size/coverage in the detail line.
  The user rejected the old "Parakeet parakeet-tdt-0.6b-v3" as confusing. Settled.
- **`TranscriptionEngine` stays as a one-implementation interface** — it is how a
  replacement would arrive. Settled.
- **Engines will ship inside the signed app** (`extraResources`), weights stay
  downloaded — ADR-0024, measured at ~50 MB total. Decided, **not implemented**.
- **Benchmark discipline**: pinned corpus hashes, `corpusDigest` manifests, model file
  hashes beside every number. Settled, implemented in `tools/stt-bench/`.
- Do not use the AskUserQuestion picker; the user answers in plain text.

## Open

- Where the two untracked docs go (see "Next").
- **Whisper's numbers were measured without its Silero gate** (weights absent; the bench
  tool reported `vad=1` while omitting the flag, now a hard failure). Its 6.91% Spanish
  is a ceiling, not a floor. Re-measuring would inform a restoration, not the removal.
- **The confidence gate is calibrated on n=12.** It is now the _only_ speech gate. Real
  calibration needs `transcription.segmentDropped` logs from real sessions.
- **No Spanglish, no meeting audio, no owner's-voice fixture.** No free code-switching
  corpus exists. The agreed plan: record once, derive the reference **from the audio**
  (not from the script, which is what made the old 12.72% tie meaningless), store the
  WAV in a **private** R2 bucket — not `invisible-assistant-releases`, which is public by
  design — and commit the reference text plus the WAV's SHA-256.
- **25 languages vs Whisper's 99** is untested outside Parakeet's set.
- "M5 Pro" is wrong in ~10 historical docs (the machine is an **Apple M4 Pro**). Only the
  three written this session were corrected; what hardware ran September's measurements
  is unknown.
- `tools/` is not type-checked by `verify` (no tsconfig covers it). New tools were checked
  manually with `tsc --noEmit`.
- Renaming the `local-parakeet` mode id to `local-model` was deliberately not done: it is
  a stored value, so it costs a second migration. One-line follow-up if code-level naming
  starts to matter.

## State

- Branch `refactor/remove-whisper`, PR https://github.com/csdev19/invisible-assistant/pull/78
- Committed: one commit, `refactor(transcription)!: one engine — Whisper is removed` —
  engine adapters, Whisper model catalog, `models.ipc.ts`, Settings' transcription-model
  section, the `models` IPC bridge, the Whisper/Silero halves of `runtime-locator.ts`, and
  `setup-local-runtimes.sh`, plus ADR-0025 and amendments to ADR-0012/0016/0017.
- Uncommitted at park time: the two untracked docs above. **Nothing half-edited** — no
  tracked file has uncommitted changes.

## For the agent

- Original request, verbatim: "tenemos una nueva implementacion" (followed by a
  pre-implementation Parakeet v3 migration guide), then "usalo solo es usar parakeet para
  todos los lenguajes", then "quita whisper y quedemos con parakeet".
- Files in play: `apps/desktop/src/main/transcription/` (`engines.ts`, `engine-process.ts`,
  `sherpa-process.ts`, `sherpa-transcription.ts`, `runtime-locator.ts`),
  `packages/overlay-core/src/{reasoning-selection,transcript-filter,speech-from-transcription,transcription-port}.ts`,
  `tools/stt-bench/` (`fetch-corpus.sh`, `manifest.ts`, `environment.ts`,
  `prepare-fleurs.ts`, `engines.sh`), `docs/adr/00{22,23,24,25}`,
  `docs/learning/2026-09-26-parakeet-v3-vs-whisper.md`.
- Check command: `bun run verify` — at park time **exit 0**: lint, format check, workspace
  package builds, type-check across 15 packages, and tests (1125 desktop + 489
  overlay-core, 7/7 turbo tasks). It does **not** type-check `tools/`, and it does not run
  the Playwright e2e specs.
- Conventions to keep:
  - **No PR in this repo gets real CI.** `pr-validation.yml` is `workflow_dispatch` only
    and `release-candidate.yml` skips on non-release PRs (ADR-0021 cost cut). A 4-second
    green check is that gate skipping, **not** a passing suite. Local `verify` is the gate.
  - The repo's own rule: audio is never committed (`tools/stt-bench/fixtures/.gitignore`).
    Public corpora are refetched by hash; synthetic fixtures are rebuilt from a seed.
  - `git add -A` in this repo sweeps up the two untracked docs. Stage deliberately.
  - Test runs flake badly under CPU contention — 21, then 6, then 1 failure appeared in
    this session and every one passed in isolation. Re-run a failure alone before
    believing it.
  - Knowledge that generalises goes to the hub, not this repo:
    `general-knowledge` PR #38 (`desktop/local-speech-to-text.md`) is open and mergeable.

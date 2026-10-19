# Continuation prompt

Continue work in the existing `invisible-assistant` checkout. Speak Spanish with
me; write repository documents in English.

## My instruction and the scope correction

The previous agent implemented and ran local setup after interpreting my request
as authorization to execute. I clarified that I wanted documents with verdicts.
I then explicitly told it to **keep everything already done**, document all the
context, and prepare this handoff for another session.

Your task now is **review, documentation and verdicts**. Preserve all existing
code, scripts, models and runtime installations. Do not implement more features,
revert changes, reinstall/delete artifacts, alter my settings or credentials,
start recording, create a branch, commit, push or open a PR unless I explicitly
ask. Do not spawn subagents without my request.

## Read before doing anything

1. Project/global instructions, including `CLAUDE.md`.
2. `docs/handoffs/2026-09-21-local-setup/README.md`.
3. That directory's `context.md`, `inventory.md` and `verdicts.md`.
4. The final local-setup section of the [archived progress log](https://github.com/csdev19/invisible-assistant/blob/f1b179aa46f89f0cd79d9130a8aebabaea537553/docs/progress.md#usable-local-setup--whisper-and-phi-35-reasoning).
5. `docs/adr/0012-local-runtime-binaries.md` and
   `docs/adr/0014-request-owned-local-reasoning.md`.
6. `apps/desktop/README.md` and the merged runtime-distribution spec/plan when
   evaluating whether a claim is implemented or merely planned.

Then inspect `git status --short --branch` and the current diff. The snapshot was
on `main` at `fdd7217`, tracking `origin/main`, with 25 tracked modified files and
7 untracked implementation/documentation files before the handoff was added.
No implementation commit or push was made. Another session may have added work
since that snapshot: inspect before attributing or changing anything.

## Essential facts

- The merged PR #48 contained a distribution plan, not its implementation.
- Local reasoning uses **llama.cpp**, not Ollama. Ollama was not installed.
- Whisper v1.9.2 + large-v3-turbo and llama.cpp b10865 + Phi-3.5 Mini Q4_K_M were
  installed under `~/Library/Application Support/desktop` on this macOS arm64,
  24 GiB machine. The handoff contains exact pins, paths, measurements and hashes.
- The code previously had a local adapter but no production server startup, and
  both LLM catalog entries were unverified. The agent measured Phi and introduced
  a managed request-owned local port to close those gaps.
- The managed port serializes requests, uses an 8192-token context, starts/stops
  the child for each request and participates in coordinated app quit.
- Ask/Explain/Recap local stream wrappers now allow 90 seconds to the first
  chunk and 120 seconds overall; cloud first-chunk remains 20 seconds. Do not
  assume those deadlines also describe every digest path.
- This design is recorded in ADR-0014, but preserving the code did not constitute
  my explicit approval of each architectural choice.
- No Gemini key or persistent local-mode settings were configured for me. The
  global default remains Gemini; local Recap is independently selected.

## Evidence already available

- Final `bun run verify`: exit 0; desktop 121 passed files / 1 skipped,
  1057 passed tests / 2 skipped; overlay-core 470 passing tests.
- `bun run doctor:local --smoke`: real transcription plus a nonempty local answer
  with both models resident; passed after the final OpenSSL-free rebuild.
- Real local Electron E2E: confidential profile, no Gemini key, successful normal
  Ask, approximately 29 seconds including startup/teardown. It passed before
  that final runtime rebuild; the later standalone smoke covered the rebuilt binary.
- Standard Electron app/isolation smoke passed.
- No live owner conversation, long-meeting trial, local Recap/digest integration
  run, Spanish-quality benchmark, packaged-install test or Stage 2 release occurred.

Read the qualifications in `verdicts.md`. Do not rerun expensive builds/downloads
or change the machine just because commands are listed in these documents.
For a newly identified gap, explain the smallest useful verification and obtain
agreement before machine-changing operations.

## Deliverable

Write a review document under this handoff directory with:

- An overall verdict and a verdict for setup/artifacts, runtime lifecycle,
  cancellation/queueing, deadlines, catalog selection, actual usability and
  distribution readiness.
- Confirmed findings with severity, file/line references, evidence and a concrete
  recommendation. Mark untested concerns as unverified, not proven bugs.
- A clear separation between working behavior, remaining verification and design
  decisions I need to make.
- A proposed next step that does not silently authorize implementation.

Use the prioritized review questions in `verdicts.md` as the starting point.
Summarize your conclusions in Spanish and wait for my decision before changing
application code or the local installation.

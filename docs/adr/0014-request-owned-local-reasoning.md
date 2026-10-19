# ADR 0014 — Request-owned local reasoning for developer setup

- **Status:** accepted; implemented and merged (verification is recorded in [`docs/progress.md`](https://github.com/csdev19/invisible-assistant/blob/f1b179aa46f89f0cd79d9130a8aebabaea537553/docs/progress.md#usable-local-setup--whisper-and-phi-35-reasoning)).
  The Whisper build and Phi-3.5 default it describes are overtaken (see the 2026-10-16 amendment).
- **Amended by:** ADR-0015 (Qwen default), ADR-0024 (engines bundled), ADR-0025 (Whisper removed)
- **Date:** 2026-09-21

## Context

The product owner requested a usable, fully local setup. The local provider and
child lifecycle existed, but production always passed a null server URL and all
language-model entries were unverified. Installing binaries alone could not
enable local responses. The merged runtime-distribution plan is still a plan.

See [ADR-0012](0012-local-runtime-binaries.md) for artifact policy and the
[main-process convention](https://github.com/csdev19/general-knowledge/blob/main/desktop/main-process-architecture.md)
for subsystem composition.

## Decision

- Build Whisper v1.9.2 and llama.cpp b10865 from their pinned upstream tags for
  local development. Both are static builds with embedded Metal shaders, placed
  at the locator's fixed paths. No Homebrew dylib paths are required at runtime.
- Verify the existing default, Phi-3.5 Mini Instruct Q4_K_M, from a pinned Hugging
  Face revision, by downloading and hashing its actual bytes. Keep Llama 3.1
  unverified until separately measured. The setup script reads the app catalogs.
- Register one local reasoning subsystem. It creates a child on demand inside
  the provider's streamed request and stops it in `finally`. Ask, Recap and digest
  share a serial queue, so they never contend for multiple model allocations or
  overwrite the child identity record. Cancelled waiters do not start children.
- Use an explicit 8192-token context rather than Phi's native 128K allocation on
  this 24 GB laptop. Oversized requests retain the provider's explicit error path.
- A real Electron Ask hit the cloud-oriented 20-second first-chunk timeout.
  Local streams receive 90 seconds for queueing, cold loading and prompt evaluation;
  the overall 120-second deadline remains, and cloud streams retain 20 seconds.
- Startup performs identity-checked orphan cleanup. Quit aborts local requests
  and waits for their children to exit. The existing confidential gate remains
  the sole provider-routing authority; failure never falls back to the cloud.

## Alternatives rejected

- **Ollama:** a new backend integration; the owner clarified that the goal is
  the already-chosen local stack, rather than Ollama specifically.
- **A permanently resident child:** uses memory while idle and requires model
  switching and lease tracking across concurrent sessions/digests. Request
  ownership is the smaller working implementation for the current workload.
- **Copying the Homebrew executable alone:** its relative and absolute dylib
  dependencies do not form a self-contained runtime at the app's install path.

## Consequences

The first token includes model loading on every request. Sequential recap chunks
also reload it. Setup downloads roughly 4 GB of weights and needs CMake and the
Xcode command-line tools. Local inference handles text; screenshots still require
a vision-capable provider. Settings must explicitly select local reasoning.

## Non-goals

R2 publishing, signing/notarization, in-app runtime installation, Ollama,
local vision, a model-quality benchmark, and automatic settings/credential edits.

## Reopening condition

If measured reload latency is disruptive in real sessions, add a bounded idle
cache with model-specific leases while preserving cancellation and quit cleanup.
Increase context only after memory and latency measurements with simultaneous
transcription. External distribution still requires ADR-0012 Stage 2.

## Amendment (2026-10-16): Whisper and the Phi default are gone

Request-owned local reasoning (the llama-server lifecycle owned by the request)
stands. Two details changed. The setup no longer builds Whisper, since ADR-0025
removed it, and the setup scripts are `apps/desktop/scripts/setup-local-llama.sh`
and `setup-local-sherpa.sh`. The default local model is no longer Phi-3.5 Mini:
`apps/desktop/src/shared/models/llm-catalog.json` lists `qwen3.5-4b-instruct`,
`qwen3.5-9b-instruct` and `qwen3.5-2b-instruct` first (ADR-0015), with Phi-3.5 and
Llama 3.1 kept as further entries. "External distribution still requires ADR-0012
Stage 2" is superseded by ADR-0024.

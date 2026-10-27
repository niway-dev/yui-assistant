# ADR 0012 — Local model runtime binaries: built from pinned upstream sources, distributed later

- **Status:** accepted (2026-09-05, product owner); Stage 2 and the Whisper half were
  overtaken (see the 2026-10-16 amendment).
- **Amended by:** ADR-0024 (engines ship inside the app); ADR-0025 (Whisper removed);
  the 2026-10-27 amendment below (sherpa-onnx built from source, loopback only)
- **Date:** 2026-09-05
- **Closes:** open decision O1 in `docs/execution-plan.md` §8 ("Native binary
  hosting"), which blocks Phase 11.
- **Applies to:** the local transcription (`whisper-server`) and local
  reasoning (`llama-server`) runtimes of the desktop overlay product.

## Context

Phase 11 runs two engines on the user's machine: Whisper for transcription and
a GGUF language model for reasoning. Both are C++ programs (whisper.cpp,
llama.cpp) that the app runs as local HTTP servers rather than loading
in-process — the reasoning is in
`docs/specs/2026-09-04-local-models-research.md`. The prior implementation
downloaded those executables from `sohzm/cheating-daddy`'s GitHub releases,
which this app cannot do (`09-reimplementation-reference.md` §9), and the
binary it left on this machine is excluded by ADR-0002 rule 5.

Verified on 2026-09-04, against sources rather than assumptions:

- `brew install llama.cpp` installs `llama-server`.
- `brew install whisper-cpp` does **not** install `whisper-server`: the
  formula builds with `-DWHISPER_BUILD_SERVER=OFF`. It installs
  `whisper-cli`, which reloads the model on every call and is unusable for a
  live session.
- `ggml-org/whisper.cpp` releases publish no macOS binaries (Windows, Linux
  and CUDA archives only, plus an xcframework library).
- `@tanstack/ai-openai`'s OpenAI-compatible adapter targets `llama-server`
  directly; Whisper is called through a product-owned port
  (`docs/specs/2026-09-04-live-transcription-pipeline-design.md` §3).

There is no third-party source of a usable `whisper-server` for macOS that
this project may point at.

## Decision

**Two stages, decided together, built one at a time.**

### Stage 1 — local development (now)

1. **The app never depends on `PATH` or on a package manager.** It resolves
   each runtime at a fixed layout under Electron's `userData`:
   `runtimes/<runtime>/<version>/<binary>` (e.g.
   `runtimes/whisper-server/v1.9.2/whisper-server`) and each model at
   `models/<engine>/<file>` (e.g. `models/whisper/ggml-large-v3-turbo.bin`).
   Resolution lives in one function per engine (the _runtime locator_),
   which returns either the paths or the exact instruction to obtain them.
2. **Binaries are built by us from pinned upstream tags** with a repository
   script (`scripts/setup-local-runtimes.sh`): whisper.cpp at `v1.9.2` with
   `-DWHISPER_BUILD_SERVER=ON -DBUILD_SHARED_LIBS=OFF`, Metal on; llama.cpp
   at a tag pinned when Plan 4 starts. The script writes into the layout
   above. Homebrew's `llama.cpp` is acceptable as an interim source for
   `llama-server` only if the script copies it into the same layout; the app
   still never reads `PATH`.
3. **Model weights are downloaded from Hugging Face at a pinned repository
   revision**, resumable (`curl -C -` now; Plan 2's in-app downloader later),
   and verified against a SHA-256 pinned per file. A mismatch is rejected,
   never kept. Weights already present on this machine from the prior app's
   config directory may be copied in: they are third-party artifacts
   (whisper.cpp models are MIT; Qwen GGUF is Apache-2.0), not prior-app code.
4. **Provenance ledger rows** are added for each runtime (built from source
   at a pinned tag, upstream licence MIT) and each model file (source
   repository, revision, licence).

### Stage 2 — distribution to other users (before any external release)

Required before the first external binary (Phase 10), **not** part of Phase
11's first plan:

- The same script's output becomes release artifacts on the project's **own
  release channel**, with SHA-256 checksums generated as part of that
  release; the runtime locator gains "download and verify" as a second
  strategy behind the same signature.
- Code-signing and notarisation of those executables under the app's
  identity, and the entitlement review `docs/execution-plan.md` Phase 11
  lists (external child processes need no JIT relaxation in the app bundle;
  the review decides what the packaged layout needs).
- Windows/Linux builds of the same pinned tags, or an explicit "macOS only"
  release note.

Stage 2 is a separate ADR amendment or successor ADR when it is designed; this
ADR only commits that it exists and that Stage 1 must not make it harder
(hence the versioned layout and the single locator seam).

## Amendments

- **2026-10-27 — sherpa-onnx is built from source with a loopback patch.** Upstream's
  offline websocket server binds `0.0.0.0` (`server_.listen(asio::ip::tcp::v4(), port)`,
  no host option), which exposes the engine to the local network. Following this ADR's
  "built by us from pinned upstream tags" rule, `apps/desktop/scripts/build-sherpa-from-source.sh`
  now builds the `v1.13.8` tag (commit `11afbd009a7f8c08f4bcf2fc1b265d0df4670fbf`) with
  `apps/desktop/scripts/patches/sherpa-onnx-v1.13.8-loopback.patch` (bind `127.0.0.1`), and
  the downloaded prebuilt is gone. Details in the ADR-0024 amendment of the same date.

- **2026-10-16 — overtaken in two ways.** [ADR-0024](./0024-engines-ship-inside-the-app.md)
  ships engines inside the signed app (`apps/desktop/electron-builder.yml`
  `extraResources: engines`, staged by `apps/desktop/scripts/stage-engines.sh`),
  so "distributed later" is no longer a download.
  [ADR-0025](./0025-one-transcription-engine.md) removed Whisper entirely: there
  is no `whisper-server`, and transcription is Parakeet through sherpa. The
  `scripts/setup-local-runtimes.sh` named below no longer exists; it is replaced
  by `apps/desktop/scripts/setup-local-llama.sh` and `setup-local-sherpa.sh`,
  driven by `bun run setup:local` (`apps/desktop/scripts/local-setup.ts`). The
  llama.cpp half of this ADR still applies.

- **2026-09-27 — Stage 2's shape is decided, and it is not a download.**
  [ADR-0024](./0024-engines-ship-inside-the-app.md) settles what this ADR left
  open ("a separate ADR amendment or successor ADR when it is designed"):
  engines ship inside the signed app bundle and only weights are downloaded. The
  2026-09-16 spec that designed Stage 2 as an R2 download is redirected, keeping
  its reproducible build job and dropping its delivery half.

- **2026-09-06 (Plan 1, Task 17/20) — the build also needs
  `-DWHISPER_BUILD_EXAMPLES=ON`.** Stage 1 above quotes only
  `-DWHISPER_BUILD_SERVER=ON -DBUILD_SHARED_LIBS=OFF`. In whisper.cpp `v1.9.2`
  the `whisper-server` target lives under `examples/server/`, so with examples
  off the target does not exist and the script's `cp build/bin/whisper-server`
  fails; `apps/desktop/scripts/setup-local-runtimes.sh` therefore passes
  `-DWHISPER_BUILD_EXAMPLES=ON` as well, and the real build on 2026-09-05
  confirmed it (`[100%] Built target whisper-server`). This records the flag so
  a future maintainer does not "clean up" the script to match the flag list
  above. The decision itself is unchanged.

## Alternatives rejected

- **Homebrew as the runtime source.** Solves `llama-server` only; no
  `whisper-server`. Would also make the app read `PATH`, which breaks the
  moment a packaged app runs on a machine without Homebrew.
- **In-process native modules** (`node-llama-cpp`, `smart-whisper`,
  `sherpa-onnx-node`). Would be the app's first native modules (asar
  unpacking, per-platform prebuilds, signing), covers the two engines with
  two different technologies, and the Whisper options are less mature than
  whisper.cpp's own server. Not excluded forever; not the first step.
- **Ollama for reasoning.** Comfortable and officially supported by
  `@tanstack/ai-ollama`, but an always-resident third-party daemon that does
  not transcribe, so Whisper still needs this decision. Remains a valid
  alternative backend for Plan 4 if the user prefers it; it does not close
  O1.
- **Upstream release binaries.** None exist for `whisper-server` on macOS.
  `llama.cpp` publishes some, but pointing at another project's release
  assets is exactly what §9 forbids for anything the app downloads on the
  user's behalf.
- **Requiring the user to supply arbitrary paths.** Considered as the
  fallback shape; rejected as the primary UX because a wrong binary (no
  Metal, wrong version) fails silently or slowly. The fixed layout plus a
  script gives one known-good path.

## Consequences

- Phase 11 is unblocked for local development on this machine.
- `scripts/setup-local-runtimes.sh` and the runtime locator are Plan 1
  deliverables; `llama-server` joins the layout in Plan 4.
- The provenance ledger gains its first native-runtime rows.
- Phase 10's "shippable" exit criteria implicitly include Stage 2; the
  execution plan's O1 row records this ADR as closing O1 _for development_
  and names Stage 2 as the remaining gate before external release.
- Windows/Linux stay unverified for local models, as they already are for
  system audio and the overlay itself.

## Non-goals

- Deciding the hosting provider, signing pipeline or update mechanism for
  Stage 2.
- Choosing the reasoning model or the transcription model catalog (Plans 2
  and 3).
- Any change to ADR-0002: the prior app's binaries stay excluded.

## What would reopen this

- `ggml-org/whisper.cpp` publishes signed macOS `whisper-server` binaries, or
  Homebrew's formula enables the server: Stage 1's script could then be
  replaced by a verified download, keeping the layout and the locator.
- A native in-process runtime with Metal support for both engines matures to
  the point that a subprocess is more complexity than it removes.
- The product ships to external users: that does not reopen Stage 1, it
  starts Stage 2.

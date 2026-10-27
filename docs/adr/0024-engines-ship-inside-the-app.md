# ADR 0024 — Engines ship inside the signed app; only weights are downloaded

- **Status:** accepted by the product owner (2026-09-27, "ya tenemos que empezar
  a pensar en una app bundled ya quiero distribuir una beta"). **Implemented on
  branch `wip/composer-and-bundled-engines` (2026-09-30), amended below**; the
  bundle has been packaged unsigned and inspected, but no signed build has run
  yet, so the signed path is not verified.
- **Amended by:** the 2026-10-27 amendment below (patched sherpa-onnx build)
- **Date:** 2026-09-27
- **Amends:** ADR-0012 Stage 2, and redirects the 2026-09-16 runtime-distribution
  spec (design-approved, nothing implemented).

## Context

ADR-0012 Stage 2 committed that local engine binaries would reach other users
somehow, and left the shape "for when it is designed". The 2026-09-16 spec
designed it as a **download**: engines published to the project's R2 bucket under
a `runtimes/` prefix, fetched by the app against a catalog pinned inside the
signed bundle, verified by SHA-256.

That spec's own problem statement is the one a real machine hit on 2026-09-27:

> the only way to obtain `whisper-server` is to compile whisper.cpp with `cmake`
> on every machine. That is fine for one developer laptop and wrong for the
> second one, and **impossible for anyone who installs a DMG**.

Observed on the owner's machine that day: Home's **Answers** row offered a 1.3 GB
model with a disabled Download button, because `llama-server` was absent. The
panel showed "Needs 2.3 GB · 14 GB free" — satisfied — so the only visible
information pointed at the wrong cause. The fix available to the owner was a
terminal command.

**The spec never evaluated bundling.** Its rejected alternatives are all _hosting_
choices (GitHub Releases of a private repo, a separate public repo). The word
"bundle" does not appear in it. This ADR fills that gap rather than reversing a
considered decision.

### Measured sizes

Taken from the installed runtimes on 2026-09-27, counting only what the product
actually launches:

| Engine           | Shippable footprint                                                                                               |
| ---------------- | ----------------------------------------------------------------------------------------------------------------- |
| `whisper-server` | 3.5 MB                                                                                                            |
| `llama-server`   | 14 MB                                                                                                             |
| sherpa-onnx      | **32.9 MB** — the offline websocket server (2.4 MB) plus three dylibs, of which `libonnxruntime.dylib` is 27.4 MB |
| **Total**        | **~50 MB**, or ~47 MB once Whisper is removed                                                                     |

The 59 MB currently installed for sherpa-onnx is its full release with ~25 demo
binaries; exactly one of them is used. Against an Electron app whose baseline is
150–250 MB, the engines are a 20–30% increase — and they are the difference
between opening a DMG and opening a terminal.

## Decision

**Executables ship inside the signed app bundle. Weights are downloaded.**

The line is the distinction between code and data, and every consequence follows
from it:

1. **Engines go in `extraResources`** (electron-builder), signed and notarized as
   part of the app, resolved from `process.resourcesPath`.
2. **Weights keep the mechanism that already works** — `model-download.ts`'s
   `.partial` → SHA-256 → `rename`, the pinned catalog, the Settings row with
   progress, cancel and retry. Nothing about the model path changes.
3. **`setup-local-runtimes.sh` and `setup-local-sherpa.sh` become development
   tools only.** They stop being a precondition for using the app. `setup:local`
   remains how a contributor builds from source.
4. **CI produces the binaries the DMG consumes.** The spec's `release-runtimes.yml`
   is kept almost whole — reproducible build, pinned upstream tag, recorded cmake
   flags, `provenance.json` — but its output is a build input rather than a public
   download. This is the part that must exist before the decision can be
   implemented, and it does not exist yet.
5. **The engine catalog stays**, as the record of what is inside the bundle
   (version, upstream commit, hash) rather than as a download manifest. Provenance
   is a licensing obligation, not an artefact of downloading.

## Amendment, 2026-09-30 — how the beta implements it

The owner chose to build the engines inside the existing release job rather than
write `release-runtimes.yml` and rewrite the 2026-09-16 spec first. Decision 4's
precondition ("CI produces the binaries") is met that way; its provenance half is
deferred. What changed against the text above:

- **CI builds the engines inside `release-desktop.yml`**, on the same macOS arm64
  runner that signs and notarizes: `setup-local-llama.sh` compiles llama-server
  from the pinned tag, `setup-local-sherpa.sh --runtime-only` fetches the pinned
  sherpa-onnx release, and `scripts/stage-engines.sh` copies what the app spawns
  into `apps/desktop/engines/`, which `extraResources` ships as
  `Contents/Resources/engines/`. There is no separate `release-runtimes.yml` and
  no public binary anywhere. Cost: every release recompiles llama.cpp.
- **One dylib, not three.** `otool -L` shows the sherpa server links only
  `libonnxruntime.dylib`, through its own `@loader_path/../lib` rpath; the C and
  C++ API dylibs are unused. The staged engines are **44 MB**, not ~47.
- **The catalog is `engines/manifest.json`**, written by `stage-engines.sh` with
  each file's upstream version and SHA-256. It is a record inside the bundle, not
  yet the upstream-commit and cmake-flags `provenance.json` decision 5 names.
- **The release is arm64 only.** The engines are arm64 builds, so the job no
  longer produces an x64 DMG that would install an app whose local models
  cannot start.
- **Packaging refuses to run without engines.** `stage-engines.sh` fails when a
  file is missing or not arm64; `package:dev`, `build-mac-local.sh` and the
  release job all run it first. This closes the consequence below about a DMG
  silently having no engines.
- **Engines are signed with `entitlements.mac.inherit.plist`**, which lost
  `com.apple.security.inherit`: that key requests the parent's App Sandbox, and
  this app is not sandboxed.
- The locator checks `process.resourcesPath/engines/` first and falls back to the
  `userData` development layout (`src/main/transcription/bundled-engines.ts`).

Still open: the sherpa-onnx engine is an upstream prebuilt with no pinned
checksum (`setup-local-sherpa.sh`'s KNOWN GAP), and ADR-0002's provenance
attestation before the first external binary is an owner decision that this
amendment does not take.

## Amendment, 2026-10-27 — sherpa-onnx is built from source with a loopback patch

Fact that changed: sherpa-onnx's `sherpa-onnx-offline-websocket-server` binds every
interface. Upstream `sherpa-onnx/csrc/offline-websocket-server-impl.cc` calls
`server_.listen(asio::ip::tcp::v4(), port)` (0.0.0.0), unchanged through v2.0.1, and the
server has no host option, so anyone on the same network could reach the transcription
engine of every shipped Yui (backlog R05).

The bundled binary is no longer the upstream prebuilt. `apps/desktop/scripts/build-sherpa-from-source.sh`
builds the `v1.13.8` tag (commit `11afbd009a7f8c08f4bcf2fc1b265d0df4670fbf`, checked) with
`apps/desktop/scripts/patches/sherpa-onnx-v1.13.8-loopback.patch`, which listens on
`127.0.0.1`. `setup-local-sherpa.sh` calls it, `stage-engines.sh` refuses any sherpa-onnx
that lacks the loopback `BUILD.json` and records the tag commit and patch hash in
`engines/manifest.json`, and `release-desktop.yml` caches the build keyed on the patch
and script contents. The prebuilt path is removed. onnxruntime remains the prebuilt dylib
that upstream's CMake downloads.

This closes the "upstream prebuilt with no pinned checksum" gap above for the sherpa-onnx
server binary only. `libonnxruntime.dylib` is still a prebuilt binary: upstream's
`cmake/onnxruntime-osx-arm64.cmake` at v1.13.8 downloads onnxruntime 1.28.2 from
`csukuangfj/onnxruntime-libs` with a pinned `URL_HASH` (SHA256), so the download is
integrity-checked against upstream's pin. We do not rebuild it or compare it with
Microsoft's release; trusting upstream's pin is the remaining, accepted gap.

## Why, beyond size

- **Signing and notarization stop being a problem.** One artefact, one
  notarization. An executable downloaded into `Application Support` carries
  Gatekeeper quarantine and needs its own signature and ticket to run; it is the
  fragile path on macOS, and the spec would have had to solve it.
- **A failed code download is a broken install; a failed weight download is a
  retry.** Data is recoverable. Code arriving late means a feature that silently
  does not exist.
- **Version coupling.** The engine's CLI and protocol must match the app's code —
  this repository has already been bitten by exactly that class of drift. Shipping
  them together makes the pair one version instead of a matrix.
- **The platform matrix is 1.** macOS arm64 only today. The strongest argument for
  downloading engines — many platform and architecture variants — does not apply
  yet, and is the condition to revisit this under.

## Alternatives rejected

- **Download engines from R2 (the 2026-09-16 spec).** A good design for a problem
  this product does not have yet, at the cost of the hardest macOS problem
  (running a downloaded, quarantined executable) and an app × engine version
  matrix. Its build half is kept; its delivery half is not.
- **Require Ollama, LM Studio or any external runtime.** Already rejected in the
  desktop README ("Ollama is not required"), and reaffirmed: a memory assistant
  that asks a person to install a second application first has no install story.
- **Keep asking for `bun run setup:local`.** It is the current state, it is why
  this ADR exists, and it is not shippable to anyone.
- **Bundle the weights too.** A 642 MB checkpoint and a 1.3–6.2 GB language model
  make a DMG nobody downloads, and they are the part a person legitimately chooses
  between. Weights are data, sized per taste; engines are not.
- **Ship the whole sherpa-onnx release.** 59 MB for 25 binaries when one is used.
  Ship the server and its three dylibs.

## Consequences

- The DMG grows by ~50 MB. Accepted explicitly, with the number measured rather
  than estimated.
- **Local transcription and local answers work on a fresh install**, which is the
  point. Choosing a _model_ still requires a download; choosing an _engine_ no
  longer requires anything.
- `runtime-locator.ts` grows a second lookup: bundled resources first, the
  `userData` path second so a developer build keeps working. The spec's
  "single locator seam" is what makes this a small change.
- The engines must be built by CI for release, so a release gains a dependency
  that today runs on a laptop. **Until that CI job exists, this decision cannot
  ship** — and a DMG built without it would silently have no engines.
- Updating an engine now requires an app release. Correct for a coupled pair, and
  a real loss of flexibility worth naming.
- `asarUnpack` already exists for native modules; binaries in `extraResources`
  sit outside the asar by construction, so the existing hardened-runtime posture
  is unchanged.

## Non-goals

- Bundling weights, or changing where weights come from.
- Windows and Linux, which are unverified for local models already (ADR-0012).
- In-app engine _updates_. An engine changes with the app.
- Removing the development setup scripts.
- ~~Implementing any of this before the spec is rewritten.~~ Superseded by the
  2026-09-30 amendment: the release job answers the CI question directly.

## Reopen when

A second platform or architecture ships, which turns one bundle into a matrix and
makes per-platform downloads pay for themselves. Or if an engine's size grows to
where a DMG is the problem — `libonnxruntime.dylib` at 27.4 MB is over half the
total, so a leaner build of it is the first lever, not a return to downloading.
Or if engine updates start needing to outpace app releases, which would be
evidence the coupling argument above is wrong.

# Local runtime binary distribution (ADR-0012 Stage 2) — specification

> **Status (checked 2026-10-16):** Superseded by ADR-0024 (see the note below); its plan was deleted unshipped (see git history).
> Current description: `apps/documentation/src/content/docs/desktop/setting-up-a-machine.mdx` and `apps/documentation/src/content/docs/desktop/transcription-engines.mdx`.

> **SUPERSEDED IN DIRECTION, 2026-09-27 — do not implement §2.1 or §2.2 as
> written.** [ADR-0024](../adr/0024-engines-ship-inside-the-app.md) decided
> that engines ship **inside the signed app bundle** (`extraResources`) and only
> weights are downloaded. This document designed the opposite: engines published
> to R2 and fetched by the app. Bundling was never evaluated here — the word does
> not appear below, and the rejected alternatives are all hosting choices.
>
> **What survives:** §4's build job (reproducible build, pinned upstream tag,
> recorded cmake flags, `provenance.json`) and the pinned-catalog validation
> shape. Its _output_ becomes a build input for the DMG rather than a public
> download. **What does not:** the `runtimes/` R2 prefix, the in-app download
> flow, and the Settings install button.
>
> This file is kept as the record of a design that was approved and then
> redirected, not as a plan to follow.

> **Status, 2026-09-16: design approved by the product owner; nothing here is
> implemented.** This is the design ADR-0012 said Stage 2 would get "when it is
> designed". It is recorded as an amendment to ADR-0012 by the implementation
> plan, not as a successor ADR: the decision (own release channel, pinned
> checksums, signed executables) is unchanged; this document fixes the shape.
>
> Scope of the first iteration, decided 2026-09-16: a **generic runtime
> installation mechanism, wired for `whisper-server` only**, **macOS arm64
> only**, **explicit install button in Settings** plus a call to action where
> the session reports the missing engine. `llama-server` reuses the mechanism
> later with a catalog entry and a Settings row; no code for it is written now.

## 1. The problem, as observed

On a freshly set-up machine (2026-09-16) the app starts, captures audio, and the
Thread shows:

```
Transcription unavailable: binary missing: <userData>/runtimes/whisper-server/v1.9.2/whisper-server;
model missing: <userData>/models/whisper/ggml-large-v3-turbo.bin
The local Whisper engine is not installed for this app yet, and the app cannot download it …
From the repository root run: bash apps/desktop/scripts/setup-local-runtimes.sh …
```

The model half already has an in-app answer (Settings → Transcription model,
`model-download.ts`: resumable, SHA-256 verified). The engine half does not: the
only way to obtain `whisper-server` is to compile whisper.cpp with `cmake` on
every machine. That is fine for one developer laptop and wrong for the second
one, and impossible for anyone who installs a DMG.

What exists today and is reused, verified by reading it:

| Piece                                                                                                  | Where                                                  | Reused as                               |
| ------------------------------------------------------------------------------------------------------ | ------------------------------------------------------ | --------------------------------------- |
| Pinned model catalog with `url`/`bytes`/`sha256` per file, zod-validated                               | `src/shared/models/whisper-catalog.json`, `catalog.ts` | Template for the runtime catalog        |
| Resumable, verified download: `.partial` → SHA-256 → `rename`                                          | `src/main/transcription/model-download.ts`             | Generalised into an artifact downloader |
| Models IPC: catalog-resolved ids, one download at a time, refused during a session, progress broadcast | `src/main/ipc/models.ipc.ts`                           | Cloned structurally for runtimes        |
| Settings row with Download / Cancel / progress                                                         | `src/renderer/src/features/settings/model-section.tsx` | Same component shape for the engine     |
| Runtime locator with the "download and verify" seam ADR-0012 asked to keep                             | `src/main/transcription/runtime-locator.ts`            | Unchanged signature; richer `missing[]` |
| Release to Cloudflare R2 via `aws s3 cp`, gated on the bucket variable existing                        | `.github/workflows/release-desktop.yml`                | Same publish step, new prefix           |
| Build definition for the binary (pinned tag, cmake flags)                                              | `apps/desktop/scripts/setup-local-runtimes.sh`         | Becomes the producer CI runs            |

## 2. Decisions

### 2.1 Hosting: the project's R2 bucket, `runtimes/` prefix

The same Cloudflare R2 model `release-desktop.yml` already implements for DMGs
and the update feed (the pattern the product owner asked to follow). One bucket,
`invisible-assistant-releases`, three prefixes:

```
updates/    electron-updater feed              (release-desktop.yml, exists)
download/   installers                         (release-desktop.yml, exists)
runtimes/   local engine binaries              (release-runtimes.yml, this spec)
```

Public access through a custom domain once one exists in the Cloudflare
account; until then the bucket's `r2.dev` URL for development. The catalog holds
the host in one place (`RUNTIME_RELEASE_HOST`), so changing the domain is a
one-line change.

Rejected: GitHub Releases of this repository (private — assets need a token,
which would have to ship inside the app); a separate public GitHub repository
(would work, but splits the release surface across two systems for no gain
given R2 is already wired).

### 2.2 What the app trusts: a catalog pinned inside the app

`src/shared/models/runtime-catalog.json`, compiled into the signed app,
validated at module load with the same explicit `assert*` checks
`catalog.ts` uses for `whisper-catalog.json`:

```json
{
  "revision": 1,
  "host": "https://releases.invisibleassistant.example",
  "runtimes": [
    {
      "name": "whisper-server",
      "version": "v1.9.2",
      "platform": "darwin-arm64",
      "path": "runtimes/whisper-server/v1.9.2/darwin-arm64/whisper-server",
      "bytes": 0,
      "sha256": "0000000000000000000000000000000000000000000000000000000000000000",
      "license": "MIT",
      "source": "https://github.com/ggml-org/whisper.cpp/tree/v1.9.2"
    }
  ]
}
```

(`bytes` and `sha256` are filled from the first successful workflow run; a
catalog validation test rejects the zero placeholders so the app cannot ship
with them.)

Why pinned rather than a remote manifest: the SHA-256 lives in the app's own
signed release, so a compromised bucket or DNS cannot hand the app a different
executable — the same threat model ADR-0012 already applies to model weights.
A new engine version is a workflow run plus a PR that bumps the catalog, and
ships with the next app release, so engine and app always advance in tested
pairs. The cost — no engine update without an app release — is acceptable today
(`v1.9.2` since 2026-09-05).

**Reopening condition:** if the app release cycle becomes the blocker for
shipping engine versions, move to a **signed** remote manifest (public key in
the app) layered on top of this catalog as the fallback. Recorded in the
ADR-0012 amendment.

### 2.3 Artifact format: a signed raw Mach-O, `chmod 755` after verification

The bucket holds the executable itself, not an archive:

```
runtimes/whisper-server/v1.9.2/darwin-arm64/whisper-server
runtimes/whisper-server/v1.9.2/darwin-arm64/whisper-server.sha256
runtimes/whisper-server/v1.9.2/darwin-arm64/provenance.json
```

Download is the model path plus one step: `.partial` → SHA-256 → `chmod 0o755`
→ `rename`. The mode is applied **before** the rename so the invariant stays
"a file at the final path is verified and runnable".

Signing: `codesign --sign "Developer ID Application" --options runtime
--timestamp` on the Mach-O. Notarisation requires a container, so CI zips the
signed binary **only as the submission vehicle**, waits for `notarytool`, and
uploads the bare binary. A standalone executable cannot be stapled; its ticket
stays online. Files written by Node `fetch` + `fs` carry no
`com.apple.quarantine` attribute, so Gatekeeper does not intervene on `spawn`;
the signature is still required by ADR-0012 (identity, integrity, and correct
behaviour if the file ever is quarantined).

**Gate:** whisper.cpp's Metal backend embeds its shader library by default
(`GGML_METAL_EMBED_LIBRARY`). The pipeline must prove the static
`whisper-server` runs from an empty directory with Metal initialised before
the format is final. If it needs a `default.metallib` beside it, the catalog
gains `format: "tar.gz"` and the downloader extracts with `/usr/bin/tar`. The
plan makes this an explicit task with both outcomes written down.

### 2.4 Platform scope: macOS arm64 only

Everything verified in this product (system audio, overlay, Metal) is arm64.
The catalog has one platform key; the app reports `unavailable` for any
`process.platform-arch` pair without an entry (x64 macOS, Windows, Linux),
honestly and without a button. Adding x64 later is a workflow job and a
catalog entry.

### 2.5 Where the install is triggered: explicit, in Settings

A **Transcription engine** row above Transcription model, with the same states
and controls as the model row. The session's "binary missing" diagnostic
becomes a call to action that opens that row. No automatic download: 1.6 GB
of model plus the engine is a decision the person makes, consistent with the
existing model UX. No Remove control (5 MB, and it would add session-state
cases for nothing).

## 3. Producer: `release-runtimes.yml`

A **separate** workflow from `release-desktop.yml`: the engine is versioned by
the upstream tag, not by the app version.

- **Trigger:** tag `runtime-whisper-server-v<semver>` (component-prefixed, like
  `desktop-v*`) or `workflow_dispatch` with inputs `runtime` and `version`.
- **Build:** `macos-latest` (arm64). Runs `scripts/setup-local-runtimes.sh
  --binary-only --output <dir>` — the script gains those two flags so it no
  longer needs `--user-data` to build. **One place defines the cmake flags and
  the tag**; a CI binary and a locally built one are the same build.
- **Smoke gate (Metal):** copy the binary into an empty temp directory, download
  `ggml-tiny.en.bin` from the pinned Hugging Face revision, start
  `whisper-server` on a free port, wait for readiness, assert the log shows
  Metal initialised and `GET /` answers. Failure fails the workflow; nothing is
  published.
- **Sign + notarise:** only when `CSC_LINK`/`CSC_KEY_PASSWORD`/`APPLE_API_*`
  exist in the `production` Environment (same rule as the app build). Without
  them the workflow publishes an unsigned binary and says so in the job
  summary and in `provenance.json` (`"signed": false`).
- **Publish:** `aws s3 cp` to `s3://$R2_RELEASES_BUCKET/runtimes/<name>/<version>/darwin-arm64/`
  the binary, its `.sha256`, and `provenance.json` (`{ name, version,
  platform, upstreamCommit, cmakeFlags, builtAt, signed, sha256, bytes }`).
  No `latest/` (the app always requests an exact version); no prune (5 MB
  artifacts).
- **Job summary:** prints the JSON block ready to paste into
  `runtime-catalog.json`.

Manual prerequisites, owned by the product owner (~1 hour):

1. Cloudflare R2 → bucket `invisible-assistant-releases`.
2. Bucket → Settings → Public access: enable `r2.dev` for now; later attach the
   custom domain and change `host` in the catalog.
3. R2 → Manage API Tokens → Object Read & Write scoped to that bucket →
   `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`.
4. GitHub → Environment `production` → secrets above plus
   `CLOUDFLARE_ACCOUNT_ID`; variable `R2_RELEASES_BUCKET=invisible-assistant-releases`.
   Signing secrets when the Developer ID certificate is available on this
   machine.

## 4. Consumer: main process

### 4.1 `src/main/downloads/artifact-download.ts`

The engine-agnostic core extracted from `model-download.ts`:

```ts
interface DownloadArtifactOptions {
  url: string;
  bytes: number;
  sha256: string;
  finalPath: string;
  mode?: number;            // applied to the .partial before rename
  signal: AbortSignal;
  onProgress: (received: number, total: number) => void;
  fetchImpl?: typeof fetch;
}
type DownloadOutcome = /* unchanged */ done | cancelled | checksum-failed | failed;
```

Behaviour is byte-for-byte the current one (Range resume, 206 vs 200, partial
kept on cancel, partial deleted on checksum failure). `downloadModel` becomes a
thin wrapper that maps a `WhisperModelEntry` onto these options; its tests move
with the logic and keep passing unchanged.

### 4.2 `src/shared/models/runtime-catalog.ts`

`RUNTIME_CATALOG`, `runtimeEntry(name, platform)`, `runtimeDownloadUrl(entry)`,
`currentPlatformKey()` (`${process.platform}-${process.arch}`), zod schema.
`WHISPER_SERVER_VERSION` in `runtime-locator.ts` is **derived** from the
catalog entry rather than a free constant: one source for the on-disk path and
the URL.

### 4.3 `runtime-locator.ts`

`resolveWhisperRuntime(userData, modelId)` keeps its signature. `missing[]`
entries gain `installable: boolean` (true when the catalog has an entry for
the current platform). `setupInstructions` stops printing the script command
to the UI; the renderer builds the call to action from `installable`. The
script command remains in the main-process log line for developers.

### 4.4 `src/main/ipc/runtimes.ipc.ts`

Structural clone of `models.ipc.ts`: `runtimes:list | download | cancel`,
event `runtimes:progress-changed`. `list` returns one `RuntimeState` per
catalog runtime name: `{ name, version, status: installed | missing |
downloading | unavailable, progress }`. Same rules: name resolved through the
catalog before any path is built; refused while a session is active or a
download is in flight; one `AbortController`. Registered in
`src/main/index.ts` next to `registerModelsIpc`. `DesktopApi` gains
`runtimes`; `IPC_CHANNELS` gains the four channels.

### 4.5 `llama-server`

Nothing changes in `reasoning/llama-process.ts`. The catalog schema already
admits a second runtime name; adding it later is an entry, a Settings row, and
deriving `LLAMA_SERVER_VERSION` the same way.

## 5. Consumer: renderer

- `features/settings/engine-section.tsx` — Transcription engine row, sharing
  the row component `model-section.tsx` uses. States: **Installed v1.9.2** /
  **Not installed** + Install / **Downloading n%** + Cancel / **Not available
  for this platform yet** (no control). Re-lists on `runtimes:progress-changed`
  and on window focus.
- Session error block: when `missing` includes an installable binary, render
  "Local transcription engine is not installed" with **Install engine**
  (opens Settings at the engine row); when the model is also missing, a second
  button for the model. Non-installable platforms keep an honest sentence and
  no button.
- The status line lives in the session window and Settings in the base
  window, so the button needs a cross-window hop: `app.showBase` gains an
  optional `BaseNavigationTarget` (`{ settingsSection }`), which main forwards
  to the base window as `app:navigate-requested`; `base-app.tsx` opens Settings
  at that section. `SettingsSection` becomes the shared type's alias so there
  is one definition.
- i18n keys in both `packages/i18n/messages/en.json` and `es.json` (ADR-0004,
  parity test).

## 6. Error handling and states

| Situation                            | Outcome                                       | UI                                                                                                                                                  |
| ------------------------------------ | --------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| Hash mismatch                        | `checksum-failed`, `.partial` deleted         | "The downloaded engine did not match its verified checksum. Nothing was installed."                                                                 |
| Network failure / offline            | `failed`, `.partial` kept                     | Message from the fetch; Install becomes Resume                                                                                                      |
| Cancel                               | `cancelled`, `.partial` kept                  | Back to Install (resume)                                                                                                                            |
| Session active or download in flight | IPC rejects                                   | Button disabled with reason                                                                                                                         |
| No catalog entry for platform        | `unavailable`                                 | Sentence, no button                                                                                                                                 |
| Binary present but does not start    | existing `whisper-process.ts` readiness error | Existing transcription error (the installed version is the path's `<version>` segment; `provenance.json` stays in the bucket, it is not downloaded) |

Recovery for a broken install is documented (delete
`<userData>/runtimes/whisper-server/<version>/` and install again); no
Reinstall control in this iteration.

## 7. Testing

- `artifact-download.test.ts` — the current `model-download` cases (resume 206,
  restart on 200, checksum failure deletes the partial, cancel keeps it) plus
  "mode is applied before rename".
- `runtime-catalog.test.ts` — schema, placeholders rejected, URL under `host`,
  64-hex sha256, `currentPlatformKey`.
- `runtime-locator.test.ts` — `installable` true/false; version derived from
  the catalog.
- `runtimes.ipc.test.ts` — unknown name, session active, concurrent download,
  `unavailable`, progress broadcast.
- Renderer — engine row in each state; session CTA with and without an
  installable binary.
- `test:e2e:runtime-install` — against the real bucket: install, then
  `whisper-server` starts. Self-skips unless `RUNTIME_E2E=1` and the network is
  reachable (the same honesty rule the capture e2e uses).
- Workflow — the Metal smoke gate is the artifact's test; a `workflow_dispatch`
  run without a tag exercises build + gate without publishing.

## 8. Documentation and provenance

- **ADR-0012 amendment "Stage 2 — design (2026-09-16)"**: bucket and prefix,
  pinned catalog, signed raw Mach-O, arm64 only, explicit install, and the
  reopening condition from §2.2.
- `apps/desktop/README.md` — "Setting up a new machine" becomes: `bun run dev`,
  Settings → Install engine → Download model. The script is documented as the
  producer (CI) and the way to try an unpublished whisper.cpp tag.
- The PR body records what was checked and what was not verified live.
- Provenance ledger row for the published artifact (tag, commit, MIT, signed
  by whom).

## 9. Delivery

Four PRs, each mergeable alone, in this order — nothing downstream can be
tested for real until a binary is in the bucket:

1. **Pipeline** — script flags, `release-runtimes.yml`, Metal gate, R2 publish,
   provenance. First run fills the catalog values.
2. **Main process** — artifact downloader, runtime catalog, locator,
   `runtimes.ipc.ts`, tests.
3. **Renderer** — engine row, session CTA, i18n, tests, e2e.
4. **Docs** — ADR amendment, README, progress, ledger.

Estimated effort: ~3 focused days (≈1 pipeline, ≈1 main process, ≈½ renderer,
≈½ docs). The known risk is notarising a bare Mach-O for the first time.

## 10. Non-goals

- `llama-server` distribution (same mechanism, later).
- x64 macOS, Windows, Linux binaries.
- Automatic installation, engine auto-update, or a remote manifest.
- Removing or reinstalling an engine from the UI.
- Any change to the model catalog or model download behaviour.

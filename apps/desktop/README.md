# desktop — Yui

The desktop overlay: a memory assistant for live conversations (meetings, interviews) that
listens, watches and accumulates context quietly, and answers only when asked. See
[`docs/execution-plan.md`](../../docs/execution-plan.md) for the full product plan and phase
history, and [`docs/features/`](../../docs/features) and [`docs/architecture.md`](../../docs/architecture.md)
for the decisions behind this app's shape.

Built with [electron-vite](https://electron-vite.org) 5, Electron **44.1.1 exact** (ADR-0003),
React 19 and CSS Modules, packaged by electron-builder 26.

## Provenance

This application was independently implemented after research into
[`cheating-daddy-cris`](https://github.com/csdev19/cheating-daddy-cris), itself a fork of
[`sohzm/cheating-daddy`](https://github.com/sohzm/cheating-daddy) (GPL-3.0).

That research informed behaviour-level requirements including a protected Electron overlay,
dual-channel audio labelling, an append-only session thread and explicit capture controls. No
source code from those repositories is included in this application. See
[`docs/architecture.md`](../../docs/architecture.md#clean-room-policy-and-kaipu-reuse-approval).

## License

Open source under [AGPL-3.0-only](../../LICENSE) ([why](../../docs/architecture.md#open-source-under-agpl-30-only-with-a-contributor-license-agreement)); contributions are accepted under
the [Contributor License Agreement](../../CLA.md). The name, logo and app id are not licensed;
see [`TRADEMARKS.md`](../../TRADEMARKS.md).

## Commands

```bash
bun run dev              # start with HMR (from the repo root: bun run dev:desktop)
bun run test             # unit tests (main process) + component tests (renderer)
bun run test:e2e         # build, then run the Phase 1 Playwright smoke test against the BUILT app
bun run test:e2e:overlay # build, then run the Phase 2 protected-overlay acceptance suite
bun run check-types      # `bun check` for the node and web projects
bun run build            # type-check, then electron-vite build -> out/

bun run package:dev      # unpacked build, for a quick local smoke test
bun run package:mac      # signed (and notarized) macOS build — see Signing below
```

## Local setup (macOS Apple Silicon)

The app uses **sherpa-onnx with the Parakeet checkpoint** for local
transcription and **llama.cpp** for local text reasoning. Ollama is not
required. Whisper was the transcription engine until 2026-09-28 and was removed
once Parakeet measured better in both tested languages (ADR-0025). ADR-0024
decided engines should ship inside the signed app; that is not built, so setup
still installs them under `userData`.

From the repository root, with Homebrew and Bun available:

```bash
xcode-select --install                 # only if command-line tools are missing
brew install cmake                    # only if CMake is missing
bun install --frozen-lockfile
bun run setup:local                   # build both engines; install verified weights
bun run doctor:local --smoke           # hash files; real transcription + local answer
bun run dev:desktop
```

Quit the desktop app before setup. The default target is the development app's
`~/Library/Application Support/desktop`. For a different Electron `userData`
directory, pass `--user-data "/absolute/path"` to setup and doctor; a packaged
app can have a different directory. Setup prints its target before installing.

Installed artifacts:

| Component            | Pin                                                                 | Location under `userData`                    |
| -------------------- | ------------------------------------------------------------------- | -------------------------------------------- |
| Transcription engine | sherpa-onnx `v1.13.8` (prebuilt)                                    | `runtimes/sherpa-onnx/v1.13.8/`              |
| Transcription model  | Parakeet TDT 0.6B v3 int8, pinned revision                          | `models/parakeet/parakeet-tdt-0.6b-v3-int8/` |
| Language engine      | llama.cpp `b10865`                                                  | `runtimes/llama-server/b10865/llama-server`  |
| Language model       | Qwen3.5 4B Instruct Q4_K_M (medium tier), pinned revision + SHA-256 | `models/llm/Qwen_Qwen3.5-4B-Q4_K_M.gguf`     |

### The transcription engine

Parakeet on CPU, through a sherpa-onnx sidecar. Measured against Whisper on the
same segments (`docs/learning/2026-09-26-parakeet-v3-vs-whisper.md`): **2.45%
WER against 3.75% on English, 4.54% against 6.91% on Spanish**, at roughly a
third of the latency — which is why Whisper is gone (ADR-0025). It installs
separately from `setup:local`, because it is a prebuilt release rather than a
source build:

```bash
bash apps/desktop/scripts/setup-local-sherpa.sh          # ~700 MB
bash apps/desktop/scripts/setup-local-sherpa.sh --user-data "/absolute/path"
```

It installs `sherpa-onnx v1.13.8` (prebuilt, 59 MB) under
`runtimes/sherpa-onnx/` and Parakeet TDT 0.6B **v3** int8 (642 MB) under
`models/parakeet/parakeet-tdt-0.6b-v3-int8/`. The directory is named after the
checkpoint because the four files are one unit — a v3 encoder beside v2's
tokens decodes to noise — so **a machine that installed v2 must re-run this
script**; until it does, Home shows Parakeet as not installed and the old v2
directory can be deleted by hand. **Known gap:** this download pins a revision
but not a per-file hash (ADR-0017's gap, still open; the measured hashes are in
`docs/provenance-ledger.md`). Pick the engine on Home
before starting a session, or set the default in Settings → Transcription
engine.

### Disk budget

Everything lives under `userData`, never inside the app:

| Artifact               | Size               | Needed for                        |
| ---------------------- | ------------------ | --------------------------------- |
| sherpa-onnx + Parakeet | 700 MB             | Transcription, 25 languages       |
| `llama-server`         | 14 MB              | Local answers                     |
| Qwen3.5 2B / 4B / 9B   | 1.4 / 3.0 / 6.2 GB | Local answers, one tier is enough |

A comfortable default is about **3.7 GB** (Parakeet + Qwen 4B). On a machine
short of space, `--llm-model qwen3.5-2b-instruct` brings it to about **2.1 GB**.
Removing Whisper took roughly 2 GB out of a first install, and with it the
whisper.cpp compile — only `llama-server` is still built locally, with Metal
support. Re-running setup reuses installed binaries, verifies existing weights,
and resumes interrupted downloads. A corrupt final file is reported rather than
overwritten: move that named file aside, then rerun setup. An interrupted build
can be retried. If setup was forcibly killed, remove its empty
`<userData>/.local-setup.lock` directory only after confirming no setup is running.
Use `bun run setup:local --rebuild` to rebuild the engines without downloading
verified model files again.

`--llm-model qwen3.5-2b-instruct` (low tier, 1.4 GB) or `--llm-model qwen3.5-9b-instruct`
(high tier, 6.2 GB) installs another tier; select it in Settings (ADR-0015).
Once a tier is installed, Home's own **Answers** control can pick it for a
single session without changing the Settings default (ADR-0015 "Model
precedence").

**Language models can also be downloaded from inside the app** — this requires
`setup:local` to have installed the `llama-server` engine at least once first
(`bun run setup:local` with no `--llm-model` is enough; the engine is a
separate, one-time build, ADR-0012 Stage 2 covers signed in-app engine
installs, out of scope today). Once the engine exists, picking a not-installed
tier on Home's **Answers** row or in Settings → Language model shows its size,
the free space it needs, and a **Download** button with progress, cancel and
retry — no `setup:local --llm-model` round trip required for a tier you did
not install up front (`docs/specs/2026-09-21-local-usability-roadmap.md` §1).
`--llm-file "/path/to/model.gguf"` reuses an existing model only after its size and
hash match the catalog. `bun run setup:local --help` lists all options. `doctor:local` is a read-only
artifact check unless `--smoke` is requested; the smoke run uses temporary PID
records and synthetic audio, and terminates both engines afterwards.

### First use

1. Open Settings → Language model and choose the default Qwen3.5 tier. Home's
   **Answers** control can pick another installed model for a single session.
2. Choose **local reasoning**; choose local Recap separately if using that action.
3. Grant **Microphone** and **Screen Recording** permissions to the terminal/IDE
   launching the development app (see the permission explanation below).
4. Start a session, speak, and check that transcription appears. Use a **text Ask**
   to get a local answer. This model does not analyse screenshots.

The language engine is started lazily for each request and stopped afterwards;
Ask, Recap and digest share a queue. Reloading the model adds latency. Context is
bounded to 8192 tokens on this developer setup; an oversized request reports an
error. Local requests have a 90-second first-token budget and a 120-second total
budget, including queueing and loading. See
[`docs/features/answering-and-reasoning.md`](../../docs/features/answering-and-reasoning.md).
Gemini remains configurable in Settings for cloud/vision requests.

`bun run --cwd apps/desktop test:e2e:local` verifies a real local Ask through the
built Electron app with a confidential test profile and no Gemini key. It uses
temporary settings/sessions and symlinks to the installed artifacts. Without
those artifacts it explicitly skips; `OVERLAY_RUNTIME_USER_DATA` overrides their
source directory.

## Protected overlay foundation (Phase 2)

The app's one window is now the protected overlay itself (`src/main/overlay/`), not a plain
shell with an overlay bolted on beside it — see the [archived Phase 2 entry](https://github.com/csdev19/invisible-assistant/blob/f1b179aa46f89f0cd79d9130a8aebabaea537553/docs/progress.md#phase-2--protected-overlay--highest-risk) for why.
`setContentProtection(true)` runs immediately after construction; per-platform supporting calls
(always-on-top, all-workspaces, skip-taskbar/hidden-in-Mission-Control) are applied from
`platform-overlay-actions.ts`. Hide/restore always uses `showInactive()`, never `show()`/`focus()`.
A dev-only env var (`OVERLAY_DISABLE_CONTENT_PROTECTION=1`) disables protection for the acceptance
test's negative case; it is structurally inert in a packaged build (gated on `!app.isPackaged`,
which nothing in a real build can fake) — see `src/main/overlay/content-protection-gate.ts`.
`bun run dev:capture-visible` runs the same dev server with that flag set, for the everyday case of
just wanting to screenshot or screen-record the overlay itself (a demo, a bug report) without going
through Settings' "Show overlay in screen captures" checkbox first — see
[`docs/features/desktop-overlay-and-windowing.md`](../../docs/features/desktop-overlay-and-windowing.md)
for the runtime toggle this flag is a dev-only shortcut for.

**Permissions in dev are your terminal's, not Electron's.** When `bun run dev` launches Electron
from a terminal or IDE, macOS attributes every TCC request (Microphone, Screen Recording) to that
parent app — so "Electron" never appears in System Settings, and what the app's permission checks
report is whatever cmux/Cursor/Terminal has been granted. Grant those two to your terminal to test
capture in dev; the packaged app (`bun run package:dev` → `dist/mac-arm64/Yui.app`)
has its own identity and icon in those lists. System audio deliberately stays under the Screen
Recording permission ([`docs/features/audio-and-transcription.md`](../../docs/features/audio-and-transcription.md)), so those two
grants are all capture needs. `bun run test:e2e:capture` proves it end to end on a machine where
they are granted, and self-skips elsewhere. The reusable version of all this (TCC model, backend
decision, probe method) is `general-knowledge/desktop/permissions-and-onboarding.md`.

Audio capture, the live session thread and reasoning have since been implemented.
See the `desktop/flow/` pages in `apps/documentation` for the current state; this section describes the overlay foundation.

**Read the [archived Phase 2 entry](https://github.com/csdev19/invisible-assistant/blob/f1b179aa46f89f0cd79d9130a8aebabaea537553/docs/progress.md#phase-2--protected-overlay--highest-risk) and
[`docs/overlay-acceptance-checklist.md`](docs/overlay-acceptance-checklist.md) before trusting a
green `test:e2e:overlay` run** — the suite runs two preflight sanity checks before asserting
anything, because some automated execution environments can create and paint Electron windows
that never reach the real, physically-captured display or never obtain real OS focus, which would
otherwise produce a false pass.

## Layout

```
src/
├── main/                # Node. Owns the window(s), settings and the tray.
│   ├── index.ts         #   composition root — one register*(…) call per subsystem
│   ├── overlay/          #   the protected overlay window (Phase 2) — see above
│   ├── tray.ts           #   native menu, translated via i18n's non-React export
│   ├── infrastructure/  #   settings store (locale/theme, persisted JSON)
│   └── ipc/              #   driving adapters: one module per subsystem's handlers
├── preload/             # The only bridge. contextIsolation: true, nodeIntegration: false.
├── shared/types/         # IPC_CHANNELS + DesktopApi — the contract, imported by main AND renderer
└── renderer/             # React. Never touches Node — only window.api.
e2e/                      # Playwright, driving the packaged app
├── app.spec.ts           #   Phase 1 smoke test
└── overlay-acceptance/   #   Phase 2 acceptance test — see docs/overlay-acceptance-checklist.md
docs/
└── overlay-acceptance-checklist.md  # manual per-OS checklist required alongside the automated suite
```

## The IPC contract

`src/shared/types/ipc.ts` exports `IPC_CHANNELS`, the single source of truth for every channel
name; `src/shared/types/electron-api.ts` exports `DesktopApi`, the full shape of `window.api`.
Both sides of the process boundary import from `src/shared/types` — main to register handlers
(`src/main/ipc/*.ipc.ts`), preload to implement the bridge (`src/preload/index.ts`) — so a
channel typo or a missing handler is a compile-time error, not a silent runtime failure. See
`general-knowledge/desktop/ipc-contract.md` for the pattern.

## Shared packages

| Package  | Where           | How                                                               |
| -------- | --------------- | ----------------------------------------------------------------- |
| `i18n`   | main + renderer | `core` for the tray; `I18nProvider` / `useTranslations` in the UI |
| `tokens` | renderer        | `@import "@invisible-assistant/tokens/css/desktop"` in `base.css` |

Both sit in **`devDependencies`, deliberately**. `externalizeDepsPlugin` externalizes exactly
what `dependencies` lists, and electron-builder packages exactly that. Since these packages
export raw TypeScript with no `dist`, externalizing them would leave Node trying to `require` a
`.ts` file at runtime. As devDependencies they are bundled into `out/`, and their source stays
out of the shipped asar. Only genuine runtime deps (`electron-updater`, `zod`,
`@electron-toolkit/*`) belong in `dependencies`.

## Styling

The renderer imports the **unprefixed** token sheet (`--background`, not `--mt-background`) —
there is no shadcn here to collide with. Components use CSS Modules; there is no Tailwind and no
`web-ui` dependency, so the desktop and the web apps share a palette without sharing a component
library.

Dark mode needs no branching in React: the main process sets `nativeTheme.themeSource` from the
stored preference, Electron makes the renderer's `prefers-color-scheme` follow it, and
`app/theme.tsx` toggles the `.dark` class from that one media query.

## Testing

- **Unit / component** (`bun run test`) — `bun test`, in two suites. `test:main` runs main-process
  code on Bun, with `electron` mocked; `test:renderer` renders components against jsdom and a fake
  `window.api` (`src/renderer/src/test/fake-api.ts`). Neither needs a real Electron or IPC. For one
  file: `bun test <path>` for main, `bun run test:dom <path>` for the renderer.
- **E2E** (`bun run test:e2e`) — `@playwright/test` drives the real packaged app
  (`out/main/index.js`) via Electron's CDP bridge, not the dev server. `e2e/app.spec.ts` asserts
  the window exists and that the renderer cannot reach Node (`require`/`process` are both
  `undefined`) — the Phase 1 exit criterion. CI runs it per OS in `.github/workflows/
  ci-desktop.yml`; Linux needs a virtual display (`xvfb-run`) and `--no-sandbox` — see
  `general-knowledge/monorepos/pr-checks.md`.

## Signing and release

`electron-builder.yml` ships with placeholders. Replace `appId`, `productName` and
`publish.url`, and keep `appId` identical to `APP_ID` in `src/main/index.ts` — it namespaces the
app's data directory and the Windows taskbar grouping. This is Phase 10 work
(`docs/execution-plan.md`), not done yet.

**Locally:** copy `.env.signing.example` to `.env.signing`, fill it in, then run
`bun run package:mac`. electron-builder does not read `.env` files itself, which is why
`scripts/build-mac-local.sh` sources them first. With the `APPLE_API_*` vars set the build is
notarized and stapled; without them it is signed only.

**In CI:** `.github/workflows/release-desktop.yml` runs when release-please creates a
`desktop-v*` tag (ADR-0057). It builds, runs the core E2E against that build (ADR-0062), signs and
notarizes, attaches the DMG to the GitHub Release, and publishes the installer and the
auto-update feed to R2 (ADR-0061). It needs the signing and R2 secrets plus the
`R2_UPDATES_BUCKET` and `MAIN_VITE_WEB_URL` variables in the `production` GitHub Environment —
the workflow header lists them.

Windows and Linux targets are declared in `electron-builder.yml` but no workflow builds them; a
matrix job is sketched, commented out, at the bottom of `release-desktop.yml`. Their signing
story is not validated here.

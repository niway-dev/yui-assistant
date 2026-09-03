# desktop — Invisible Assistant

The desktop overlay: a memory assistant for live conversations (meetings, interviews) that
listens, watches and accumulates context quietly, and answers only when asked. See
[`docs/execution-plan.md`](../../docs/execution-plan.md) for the full product plan and phase
history, and [`docs/adr/`](../../docs/adr) for the decisions behind this app's shape.

Built with [electron-vite](https://electron-vite.org) 5, Electron **44.1.1 exact** (ADR-0003),
React 19 and CSS Modules, packaged by electron-builder 26.

## Provenance

This application was independently implemented after research into
[`cheating-daddy-cris`](https://github.com/csdev19/cheating-daddy-cris), itself a fork of
[`sohzm/cheating-daddy`](https://github.com/sohzm/cheating-daddy) (GPL-3.0).

That research informed behaviour-level requirements including a protected Electron overlay,
dual-channel audio labelling, an append-only session thread and explicit capture controls. No
source code from those repositories is included in this application. See
[`docs/adr/0002-clean-room-policy.md`](../../docs/adr/0002-clean-room-policy.md).

## Commands

```bash
bun run dev            # start with HMR (from the repo root: bun run dev:desktop)
bun run test           # unit tests (main process) + component tests (renderer)
bun run test:e2e       # build, then run the Playwright suite against the BUILT app
bun run check-types    # tsc for the node and web projects
bun run build          # type-check, then electron-vite build -> out/

bun run package:dev    # unpacked build, for a quick local smoke test
bun run package:mac    # signed (and notarized) macOS build — see Signing below
```

## Where this stands: Phase 1 — Application shell

This app currently ships only the process boundary, not the product. There is one window, a
tray, and two subsystems (`app`, `settings`) wired through a typed IPC contract. The protected
overlay window, audio capture, the live session thread and reasoning are Phases 2 through 9 —
see `docs/execution-plan.md`. The renderer's "Overlay" tab is a deliberate placeholder for this
reason, not the product's real UI.

## Layout

```
src/
├── main/              # Node. Owns the window, settings and the tray.
│   ├── index.ts       #   composition root — one register*(…) call per subsystem
│   ├── tray.ts         #   native menu, translated via i18n's non-React export
│   ├── infrastructure/#   settings store (locale/theme, persisted JSON)
│   └── ipc/            #   driving adapters: one module per subsystem's handlers
├── preload/           # The only bridge. contextIsolation: true, nodeIntegration: false.
├── shared/types/       # IPC_CHANNELS + DesktopApi — the contract, imported by main AND renderer
└── renderer/           # React. Never touches Node — only window.api.
e2e/                    # Playwright, driving the packaged app (see test:e2e above)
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

- **Unit / component** (`bun run test`) — `vitest`. Main-process code runs under Node; renderer
  components render against a jsdom + a fake `window.api` (`src/renderer/src/test/fake-api.ts`),
  so no real Electron or IPC is needed for these.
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

**In CI:** `.github/workflows/release-desktop.yml` builds, signs and notarizes on a `desktop-v*`
tag and attaches the DMGs to a draft GitHub Release. It needs the signing secrets in a
`production` GitHub Environment — the workflow header lists them. Publishing an update feed is
off until you set `PUBLISH_UPDATES=true` and add the bucket credentials.

Windows and Linux targets are declared in `electron-builder.yml` but no workflow builds them; a
matrix job is sketched, commented out, at the bottom of `release-desktop.yml`. Their signing
story is not validated here.

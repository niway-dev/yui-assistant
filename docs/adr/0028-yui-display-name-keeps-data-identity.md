# ADR 0028 — The assistant is called Yui; its identity on disk does not move

- **Status:** accepted by the product owner. Implemented on branch
  `feat/yui-display-name`. Amended 2026-10-23: the bundle's display name is
  "Yui Invisible Assistant"; the identity on disk still does not move.
- **Date:** 2026-09-30
- **Depends on:** ADR-0006 (no automatic data import, ever). **Touches, without
  changing:** ADR-0024's `appId`/`productName` split in `electron-builder.yml`.

## Context

The product has shipped under the working name "Invisible Assistant" since
ADR-0001 — in window titles, the sidebar brand, onboarding copy, tray
tooltips, `electron-builder.yml`'s `productName` and macOS usage-description
strings, and the repository's own `package.json` description. The product
owner chose a real name for it: **Yui**, with the subtitle "Call assistant"
(English) / "Asistente virtual" (Spanish). A `YuiFace` mascot component
already exists in the renderer (five expressive states over one SVG); this
ADR is what finally puts the name next to it.

The hard constraint is what the name is _not_ allowed to touch. Electron
resolves the `userData` directory — where `SettingsStore`, `CredentialsStore`,
the profiles store and the session store all keep their files — from
`app.getName()`, which follows electron-builder's `productName` in a packaged
build or `package.json`'s `name` field in dev, unless something overrides it.
Nothing in this app overrode it before this ADR. Inspecting the real directory
in use today confirms it: `~/Library/Application Support/desktop`, holding
`credentials.json`, `profiles/`, `sessions/`, `settings.json`, downloaded
models under `models/`, and the local engine runtimes under `runtimes/` — all
keyed on the literal string `"desktop"`, `apps/desktop/package.json`'s `name`
field, not on "Invisible Assistant" at all. Renaming the _display_ name to
"Yui" without pinning `userData` explicitly would change what `app.getName()`
returns and silently start the app against a new, empty `~/Library/Application
Support/Yui` — and ADR-0006 already decided, for the old `cheating-daddy-cris`
migration, that this product never imports old data automatically. The same
policy applies to orphaning data the product's own earlier name created.

The bundle identifier (`appId: com.invisibleassistant.desktop`) is a second,
narrower hazard: macOS keys TCC (Screen Recording, Microphone) grants on it,
so changing it would force the owner to re-grant both permissions as if this
were a new app.

## Decision

**Only the display name changes. `appId` and the `userData` directory name do
not.**

1. **User-visible copy becomes "Yui".** `packages/i18n/messages/{en,es}.json`'s
   `common.appName` ("Yui" in both locales — it is a proper name, not
   translated copy) gains a sibling `common.appTagline` ("Call assistant" /
   "Asistente virtual"), and `onboarding.welcomeTitle` becomes "Set up Yui" /
   "Configura Yui". The sidebar brand (`sidebar.tsx`) renders the `YuiFace`
   avatar next to the name and the tagline stacked underneath, matching the
   owner's mockup. Window titles (`main-window.ts`, `src/renderer/index.html`)
   and the tray tooltip (already `t("common.appName")`, so it follows for
   free) change with it.
2. **`electron-builder.yml`'s `productName` becomes `Yui`.** This is the one
   electron-builder field that changes the Dock name, the menu-bar app menu,
   Finder's `.app` name, and — through `${productName}` substitution —
   `NSIS`'s shortcut/uninstall names on Windows. The `NSMicrophoneUsageDescription`
   / `NSAudioCaptureUsageDescription` strings, which the macOS permission
   dialogs show verbatim, are reworded from "Invisible Assistant" to "Yui".
   `appId` is untouched, left exactly `com.invisibleassistant.desktop`.
3. **`userData` is pinned in code, not left to follow the name.**
   `src/main/infrastructure/pinned-user-data.ts` exports
   `resolvePinnedUserDataPath`, a pure function (Electron-free, unit-tested
   directly) that returns `join(appDataPath, "desktop")` — the exact,
   already-real directory — unless an explicit `--user-data-dir` switch is
   present, in which case it returns `null` and Electron's own resolution
   (every Playwright e2e suite's throwaway temp directory) is left alone.
   `src/main/index.ts` calls `app.setPath("userData", …)` with that result as
   the first thing the module does after declaring `APP_ID`, before
   `app.requestSingleInstanceLock()` — the first thing that actually reads
   `userData` (for its lock file). `package.json`'s own `name` field
   (`"desktop"`) is left alone too: it is what the fixed path names, and the
   dev tooling (`scripts/stage-engines.sh`, `scripts/setup-local-sherpa.sh`,
   `scripts/local-setup.ts`) already hardcodes or derives that same
   `"desktop"` path independently, so nothing else needed to change for them
   to keep agreeing with the pin.
4. **Verification is a direct path check, not an inference from code
   reading correctly.** `pinned-user-data.test.ts` asserts the resolved path
   for a representative `appData` root, and that an explicit override wins.
   `bun run package:dev` was inspected to confirm the built `Yui.app`'s
   `Info.plist` carries `CFBundleName`/`CFBundleDisplayName: Yui` while
   `CFBundleIdentifier` is still `com.invisibleassistant.desktop`.

## Alternatives rejected

- **Full rename, with a migration that copies `~/Library/Application
Support/desktop` to a new `~/Library/Application Support/Yui`.** This is
  exactly the shape of import ADR-0006 already rejected for the old app's
  data: it requires writing and trusting a one-time mover for real user
  data (credentials, sessions, downloaded models) for no benefit over a
  fixed path that needs no data movement at all. It also adds a failure
  mode ADR-0006 does not have to accept today — a migration that partially
  runs, or runs twice.
- **Keep the old internal name ("Invisible Assistant") and only add "Yui" as
  marketing copy somewhere.** Rejected as not the decision the owner made:
  the approval was specifically for the user-visible name, including the
  Dock/menu-bar identity a "marketing copy" change would leave untouched.
  It would also leave the product with two names in front of the same
  person — the mockup's sidebar brand and the Dock icon disagreeing — which
  is a worse outcome than either full rename or no rename.
- **Rename `appId` to match ("com.yui.desktop" or similar).** Rejected:
  `appId` is what macOS keys TCC grants on, so this would force re-granting
  Screen Recording and Microphone on every machine already running the app,
  for a string the user never sees. Nothing about the approved decision
  required it.

## Consequences

- The Dock, the menu bar's application menu, Finder, and (once a signed
  build exists) the macOS permission dialogs all say "Yui". The sidebar,
  window titles, onboarding, and the tray tooltip follow through the same
  i18n catalog.
- `userData`, `appId`, and the workspace package name (`apps/desktop`'s
  `package.json` `name: "desktop"`) are unchanged. A person already running
  this app sees their sessions, profiles, credentials, and downloaded models
  exactly where they left them.
- `electron-builder.yml` now documents, in its own comment, why `appId` and
  `productName` are allowed to disagree — a reader changing one of the two
  in the future has the reasoning next to the field.
- `pinned-user-data.ts` is a second, explicit seam a future contributor must
  keep passing through: anything that calls `app.getPath("userData")` still
  gets the pinned value automatically (it is set once, early, on the `app`
  object itself), so no other call site needed to change.

## Non-goals

- Renaming `@invisible-assistant/*` packages, the repository, or any other
  source-level identifier. Only user-visible copy and the two packaging
  fields named above (`productName`, the macOS usage-description strings)
  change.
- Renaming or migrating `appId` / the bundle identifier.
- Signing and notarizing a build under the new name — ADR-0024's signed
  path still has not run; this ADR only confirms the unsigned
  `package:dev` output carries the right display name and the right,
  unchanged bundle id.
- Windows and Linux packaging verification. Both remain unverified for this
  product already (ADR-0012, ADR-0024); this ADR's `pinned-user-data.ts` is
  written to resolve correctly on either, but nothing here exercises it
  there.

## Reopen when

A second display-name change is proposed — the mechanism this ADR built
(pin `userData` explicitly, change only `productName` and copy) is meant to
absorb that without a new ADR, but a _data_ migration becoming genuinely
wanted (for example, consolidating a `userData` directory per user request
rather than per this ADR's fixed name) would need its own ADR, reviewed
against ADR-0006 first, since it is exactly the kind of automatic import
that ADR was written to forbid.

## Amendment (2026-10-23): the bundle is named "Yui Invisible Assistant"

The product owner asked that Spotlight and Finder find the app by "Yui",
"invisible" or "assistant", not only by "Yui". `electron-builder.yml`'s
`productName` becomes `Yui Invisible Assistant`, so the `.app` name,
`CFBundleName`, `CFBundleDisplayName`, the Dock, the menu bar's application
menu and `CFBundleExecutable` all carry the long form. Nothing else from the
decision above moves: `appId` stays `com.invisibleassistant.desktop`,
`userData` stays pinned to `desktop`, and the assistant is still "Yui" in
every string the app shows (`common.appName`, window titles, the tray
tooltip, the macOS usage descriptions, the `yui://` sign-in scheme).

Because electron-builder names the macOS update zip after `productName`, the
long form would put spaces into the R2 keys and `latest-mac.yml` (ADR-0061).
`mac.artifactName` is therefore pinned to `${name}-${version}-${arch}-mac.${ext}`
(`desktop-<version>-arm64-mac.zip`), the stem the DMG already uses. The feed
URL, the `download/latest/yui-arm64.dmg` alias and the updater cache
directory are unchanged, so an installed 0.4.0 updates into the renamed
bundle through the normal feed. Not verified live until the next desktop
release runs: whether Squirrel.Mac also renames the `.app` on disk for an
in-place update, or the long name shows only on a fresh install from the DMG.

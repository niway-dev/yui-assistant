# ADR 0061 — Desktop auto-update from R2, reusing Kaipu's updater

- **Status:** accepted (2026-10-19, owner decision: "usa el mismo patrón que kaipu … arregla todo
  eso para que trabaje de una vez"). Implemented on `feat/desktop-auto-update`; unit-tested only.
  No release has run, so no installed build has updated itself.
- **Date:** 2026-10-19
- **Amends:** [ADR-0005](0005-kaipu-reuse-approval.md) — approves one more Kaipu subsystem, the
  updater, under its rule-5 process ("its updater … requires its own ADR").
- **Relates to:** [ADR-0024](0024-engines-ship-inside-the-app.md) (the signed bundle that is
  updated), [ADR-0002](0002-clean-room-policy.md) (clean-room policy).

## Context

`electron-updater` was a dependency, `release-desktop.yml` could already upload the feed, and
`publish.url` was `https://example.com/updates/`. Nothing in `src/` called `autoUpdater`, and the R2
upload was gated behind `PUBLISH_UPDATES`. An installed build could never update itself, so every
fix after the demo would have meant a manual reinstall.

Kaipu Record, by the same owner, ships the same stack and has released `desktop-v0.1.0` through
`desktop-v0.9.0` with an updater client and an R2 bucket holding `download/` and `updates/`.
The product-agnostic write-up is the hub's `distribution/electron-macos.md`.

## Decision

1. **Reuse Kaipu's updater.** `src/shared/updater-state.ts` and its tests are Kaipu's pure state
   machine, with comments adapted. `src/main/updater/auto-updater.ts` is Kaipu's adapter rewritten
   as an injectable factory (`createAutoUpdater`) so it can be tested without packaging. It
   downloads in the background and installs on quit, and it checks at launch, on window focus after
   30 minutes, every 6 hours and from Settings. Errors become an `error` status. It does nothing
   when the app is not packaged.
2. **Yui's own rule: never install during a session.** A restart ends the live call, so
   `updates:install` is refused while `sessionManager.isSessionActive()`. A downloaded build waits
   and `autoInstallOnAppQuit` applies it on quit. Settings disables "Restart to update" during a
   session and says when the update will install.
3. **UI:** a Settings › General "Updates" card (installed version, live status, "Check for updates" /
   "Try again" / "Restart to update", no switch to turn updates off), and a Home banner when a
   build is ready. Home only shows between sessions.
4. **Feed: one public R2 bucket, Kaipu's layout.** `download/<version>/yui-arm64.dmg` (immutable),
   `download/latest/yui-arm64.dmg` (stable alias), `updates/` (zip, blockmap, `latest-mac.yml`).
   `publish.url` is `https://updates.askyui.app/updates/`, the bucket's custom domain.
5. **The release always publishes.** The `PUBLISH_UPDATES` gate is removed. A tag release fails if
   `R2_UPDATES_BUCKET` is unset or a feed file is missing. The upload order is: versioned DMG, then
   zip and blockmap, then the `latest` alias, and `latest-mac.yml` last with `no-cache`. A failure
   before the last step leaves installed apps on the previous version.
6. **Keep the last 3 versions.** The existing prune step (`KEEP_VERSIONS: 3`, Kaipu's value) now
   runs on every tag release.

## Alternatives rejected

- **Writing the updater from scratch:** it would converge on the same code, without the event
  handling Kaipu already fixed (four of six electron-updater events were once dropped there).
- **`provider: github`:** the workflow and Kaipu already use R2, and a private repository's
  releases are not readable by an installed app without a token.
- **Restarting into the update as soon as it downloads:** it would end a live call.
- **A setting to turn updates off:** Kaipu's owner decision, kept here. A demo fleet on old
  builds is the failure this ADR exists to prevent.

## Consequences

- Before the first tag, the bucket must exist, be bound to `updates.askyui.app`, have public access
  enabled, and the repository needs `R2_UPDATES_BUCKET` plus the R2 and signing secrets.
- Proving it takes two signed releases: install version N, publish N+1, and watch the installed app
  download it and offer the restart. A locally built, unsigned app does not accept updates.
- Kaipu's own in-app update is recorded as pending a second release in its backlog, so this ADR
  reuses a design that ships, not one proven end to end.

## Non-goals

Windows and Linux feeds, a beta channel, a forced-update version gate, and delta-update tuning.

## Reopening condition

The first two signed releases show the installed app does not pick up the newer feed, or a session
is interrupted by an update.

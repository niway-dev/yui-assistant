# Session handoff

## Goal

Fix two composer UI defects (a doubled focus ring, and a primary button that is
disabled by default and reads as broken), then implement ADR-0024 — engines ship
inside the signed app bundle.

## Mode

discussion — nothing was coded this session. The three items below were diagnosed
and decided; all of them are still unwritten.

## Where we stopped

- Last done: PR #82 merged (`gemini-3.5-flash` as the stable default). Gemini was
  live-tested by the owner and answers well. Diagnosed the composer's doubled
  focus ring down to the exact CSS rule, and agreed the shape of the Ask-button
  change and that ADR-0024 gets implemented.
- Next: the one-line focus fix. In
  `apps/desktop/src/renderer/src/features/ask/ask-panel.module.css:56`, add
  `outline: none;` to the `.row > input:focus-visible` block. Then grep the other
  `*.module.css` files for inputs wrapped in a `:focus-within` row (Settings, the
  profile editor) and check whether the same doubling happens there before
  deciding whether the reset belongs in one shared place.

## Decided

- **The doubled ring is the global `:focus-visible` outline.** `base.css:72` sets
  `outline: 2px solid var(--ring); outline-offset: 2px` on everything.
  `.row > input:focus-visible` already neutralises `border-color` and
  `box-shadow` but never `outline`, so the inner `<input>` draws its own ring
  inside the one `.row:focus-within` draws. Settled; the cause is not in doubt.
- **The row's `:focus-within` ring stays as the focus affordance.** Suppressing
  the inner outline loses nothing for accessibility because the wrapper still
  shows focus.
- **The primary button is never disabled for being empty.** Empty input → the
  button is "Assist me" and calls `assistMe`. Text typed → the label becomes
  "Ask" and it calls `submit("general")`. Only the label and the trigger change;
  the button stays live. Owner's words: "si está deshabilitado que sea un ask me
  general. si escribimos que el texto cambie para que tenga sentido". Settled; do
  not reopen as a tooltip or a hint next to a grey button — that option was
  considered and rejected this session.
- **ADR-0024 gets implemented.** Engines (~47 MB measured: sherpa-onnx server +
  three dylibs, plus `llama-server`) go in `extraResources`, signed and notarized
  with the app. Weights keep downloading. Settled by the owner in this session.
- **Packaging order: a minimal signed beta first.** `extraResources` + the
  locator + a real signed/notarized `package:mac` run, delivered as a DMG to a
  second machine. Auto-update, telemetry and the Windows/Linux targets wait.

## Open

- `isDisabled` also covers `profileSlug === null` (no active session), which
  disables the whole composer silently. The decision above only settles the
  empty-input case. Does the no-session case get a visible explanation, or does
  the composer simply not render outside a session? Not answered.
- With the primary button becoming "Assist me" while empty, the ghost "Assist me"
  button in the quick-actions row is redundant in that state. Keep both, or drop
  the ghost one? Not discussed.
- ADR-0024 says the CI job that builds the engine binaries "must exist before the
  decision can be implemented", and that the 2026-09-16 runtime-distribution spec
  must be rewritten against the ADR first. Whether the beta takes a shortcut here
  — binaries built on the laptop for the first DMG, CI added after — was not
  decided.
- Phase 10 items the owner has to decide, not the agent: the provenance
  attestation ADR-0002 requires before the first external binary, the IP/licensing
  review, and the O4 privacy decisions (retention for sessions, screenshots and
  logs; whether a transport log ships; telemetry scope).
- `publish.url` in `electron-builder.yml` is still `https://example.com/updates/`.
  Does not block a hand-delivered DMG; does block auto-update.

## State

- Branch `wip/composer-and-bundled-engines`, PR https://github.com/csdev19/invisible-assistant/pull/83 (draft)
- Committed: nothing of this work. The branch is cut from `main` at 718cdd3 (the
  #82 merge) and carries only this handoff file.
- Uncommitted at park time: nothing. The tree was clean when the session parked.

## For the agent

- Original request, verbatim: "1. de momento arreglalo ahi en particular / 2.
  exacto si esta en girs hasta a mi me confunde. si esta deshabilitado que sea un
  ask me general. si escribimos uqe el texto cambie para que tenga sentido / asi
  podemos usar el assist me por defecto y podemos hacer un assist me con texto
  solo si el input esta. solo cambiamos de boton o el trigger uqe hacemos / 3.
  adr-0024 vamos a implementarlo"
- Files in play:
  - `apps/desktop/src/renderer/src/features/ask/ask-panel.module.css` — `.row`
    (line 21), `.row:focus-within` (32), `.row > input` (46),
    `.row > input:focus-visible` (56, the one to edit).
  - `apps/desktop/src/renderer/src/assets/base.css:72` — the global
    `:focus-visible` outline. Do not change this rule; it is correct app-wide.
  - `apps/desktop/src/renderer/src/features/ask/ask-panel.tsx` — the composer
    row (378), the primary button (409-415), `isDisabled` (144), and `assistMe`
    (158-164), which already accepts typed text and is what ⌘⇧A calls. The
    button change reuses it; no new ask path is needed.
  - `apps/desktop/src/renderer/src/features/ask/ask-panel.test.tsx` and
    `features/panel/panel.test.tsx` — assert the composer's disabled states and
    will need updating.
  - `packages/i18n/messages/{en,es}.json` — `ask.submit` ("Ask") and
    `ask.assistMe` ("Assist me") already exist; the switching label can reuse
    both. `ask.shortcuts` may need rewording if the Enter behaviour changes.
  - `apps/desktop/electron-builder.yml` — has no `extraResources` block yet;
    that is the ADR-0024 change.
  - `docs/adr/0024-engines-ship-inside-the-app.md` — read it before starting the
    packaging work; it is accepted but explicitly "not implemented".
  - `apps/desktop/src/main/**/runtime-locator.ts` — needs the second lookup
    (`process.resourcesPath` first, `userData` second).
- Check command: `bun run verify` (root) — result at park time: **exit 0**,
  against a clean tree at 718cdd3. Covered lint, format check, the workspace
  package build, type checks, and the tests: overlay-core 489 passed, desktop
  1125 passed / 2 skipped (122 files passed, 1 skipped). 5 of 7 turbo tasks were
  cache hits. The base the other machine starts from is green.
- Conventions to keep:
  - `packages/web-ui` has no committed `dist/`. Run
    `bun run build --filter='@invisible-assistant/*'` before `check-types`, or
    just use `bun run verify`, which does it.
  - A stacked PR (base != `main`) gets zero CI in this repo. Do not report green
    checks on one.
  - Desktop workspace deps stay in `devDependencies` on purpose (ADR-0001).
  - i18n: every user-facing string goes through `packages/i18n`, both `en` and
    `es`.

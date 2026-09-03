# Progress

Read this file alone to know where the desktop overlay build stands. One entry
per phase, appended when the phase's exit criteria are demonstrated (or when
work stops short of that, and why). See `docs/execution-plan.md` for the full
plan and `docs/adr/` for the decisions behind each choice.

---

## Phase 0 — Repository and provenance foundation

**Date:** 2026-09-03
**Status:** exit criteria demonstrated.

### What was built

- `docs/execution-plan.md` — the plan, copied in from
  `cheating-daddy-cris/documentation/10-execution-plan.md` per its own
  instruction, now the living checklist for this repository.
- `docs/adr/0002-clean-room-policy.md` — the six clean-room rules, transcribed
  from `09` §Licence.
- `docs/adr/0003-overlay-stack-and-electron-pin.md` — the stack table, the
  reason for an exact `44.1.1` pin, and where the template's existing
  `apps/desktop` Todo example goes (replaced in Phase 1, not kept alongside).
- `docs/adr/0004-locale-i18n-from-the-start.md` — **O5 closed.** i18n from the
  start, reusing the already-present `@invisible-assistant/i18n` (EN default,
  ES second locale).
- `docs/adr/0005-kaipu-reuse-approval.md` — **O7 closed.** Approved, scoped to
  exactly two Kaipu subsystems named in the spec: the permission subsystem
  (Phase 4) and the global-shortcut subsystem (Phase 3). Nothing else in Kaipu
  is approved by this ADR.
- `docs/adr/0006-no-data-import-start-clean.md` — **O2 closed.** No automatic
  import from the old app's config directory, ever; manual markdown-copy is
  the only path, and it needs no code.
- `docs/adr/0007-prompt-caching-verify-dont-assume.md` — **O6 closed as a
  policy**, not as an empirical fact (it cannot be — that needs Phase 8's
  payload assembler and a live provider call to exist first). The cost model
  will not assume caching works until a real call over the caching threshold
  confirms it; the fallback (move the stable block into the first `user`
  message) is written down now so Phase 8 does not have to rediscover it.
- `docs/provenance-ledger.md` — opened with the rows already known: the
  overlay product's own code, the two approved Kaipu subsystems, the two
  pre-existing repo packages this product reuses (`i18n`, `tokens`), and the
  vendor dependencies pinned so far (Electron, electron-vite, electron-builder,
  TanStack AI as a placeholder for Phase 8).
- `LICENSE` and `package.json#license` — proprietary, "All rights reserved" /
  `UNLICENSED`, replacing the template's MIT default. Scoped per ADR-0002 to
  what this product ships; `packages/web-ui` (used only by the inert
  `apps/web-hono`) keeps its own MIT declaration untouched.
- `package.json#scripts.verify` — `oxlint --deny-warnings && oxfmt --check . &&
bun run check-types && bun run test`. Wired into `.husky/pre-push` (replacing
  the previous lint-then-silently-reformat hook, which never ran type-checks or
  tests before a push at all).
- `.github/workflows/ci-desktop.yml` — gained an OS matrix
  (`macos-latest`, `windows-latest`, `ubuntu-latest`) for exactly the reason
  Phase 2 exists: every risky behaviour in this product's spec is
  platform-specific.
- `release-please-config.json`, `.release-please-manifest.json`,
  `.github/workflows/release-please.yml` — scoped to `apps/desktop` (the
  component this product becomes from Phase 1). Tags land as
  `desktop-v<version>`, which the existing `release-desktop.yml` already
  listens for.
- Two pre-existing lint warnings removed so `--deny-warnings` could be adopted
  as a real gate without immediately tripping on unrelated template
  scaffolding: `packages/infra-db/src/enums/index.ts` deleted (genuinely
  unreferenced — not in that package's `exports` map); `packages/domain/src/
constants/index.ts` given a real placeholder export instead of being deleted,
  because `packages/domain`'s `exports` map declares `./constants` as public
  API.

### Evidence

- `bun run verify` — clean, exit 0 (oxlint 0 warnings/0 errors, oxfmt --check
  clean, `check-types` and `test` both green across all 14 workspace
  packages/apps).
- Deliberate lint error (`no-dupe-keys` in a scratch edit to
  `apps/desktop/src/shared/types/settings.ts`) → `bun run lint` exits 1.
  Before this phase's `--deny-warnings` change, the same violation exited 0 —
  oxlint's default config only warns, so the "a deliberate lint error fails
  the pipeline" exit criterion was **not actually true** until this phase
  fixed it. Reverted after the check.
- Deliberate type error (`number` assigned a `string` literal in the same
  file) → `tsc --noEmit` exits 2. Reverted after the check.
- `actionlint` (all workflows, including the two new ones) — 0 findings.
- `git log`: no commit in this branch touches
  `cheating-daddy-cris/{src,test,tools}` — only `documentation/*.md` was ever
  opened, via the `Read` tool, never copied.

### Not yet exercised

- `release-please`'s actual behaviour (opening a release PR) — it has no
  conventional-commit history to react to yet on `main`; first real run
  happens after this stack merges and Phase 1 commits land.
- "CI green on an empty app" — the literal empty/minimal shell does not exist
  yet; `apps/desktop` still holds the template's Todo CRUD example through the
  end of this phase. CI is green on _that_ app. Phase 1 replaces it and this
  criterion gets re-checked against the real minimal shell then.

### Decisions made this phase

ADR-0002 through ADR-0007 (see above). No phase-0-specific decision needed
outside the ADR set already required by the plan.

### Environment constraint (recorded once, applies to every phase from here)

This build runs from a single macOS (Darwin) development machine with no
Windows or Linux hardware available. Every phase's Windows/Linux behaviour is
implemented from the spec and gets an automated CI leg on those runners
(`ci-desktop.yml`'s matrix), but **hands-on verification — actually running
the app and watching it behave — only happens on macOS in this environment.**
This is stated plainly rather than silently treated as covered by "the CI
matrix is green": a green CI run proves the app builds and its unit/component
tests pass on that OS, not that (for example) content protection actually
excludes the window from a real screen capture there. Phase 2 is where this
stops being a footnote — see its entry once that phase starts.

---

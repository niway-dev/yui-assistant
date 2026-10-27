# ADR 0005 — Kaipu reuse approval (open decision O7)

- **Status:** accepted
- **Amended by:** ADR-0061 (approves reusing Kaipu's updater)
- **Date:** 2026-09-03
- **Applies to:** `apps/desktop`'s permission subsystem (Phase 4) and global-shortcut
  subsystem (Phase 3)
- **Blocks:** Phase 1 (structure — decided here), Phase 4 (permissions)

## Context

`kaipu-record-monorepo` (`apps/kaipu-record`) is MIT-licensed and a _different_
codebase from `cheating-daddy-cris` — ADR-0002's clean-room rules govern the GPL
repository specifically and do not forbid reading Kaipu; ADR-0002 rule 5
instead requires this ADR to exist before reusing from it, package by package,
with its notices retained.

`09-reimplementation-reference.md` names two specific Kaipu subsystems as the
shape to copy, not just study:

- §2/Onboarding: _"`kaipu-record`'s `src/main/permissions.ts` (`checkPermissions`
  / `requestPermission` / `openSystemSettings`) is the shape to copy."_
- §8: _"`kaipu-record` has an equivalent subsystem in
  `src/main/shortcuts/global-shortcuts.ts`, including re-registration after a
  window that suspends shortcuts is destroyed. Reuse that pattern rather than
  writing a third one."_

## Decision

**Approved, scoped to exactly what the spec names:**

1. **Permission subsystem** — `kaipu-record`'s `checkPermissions` /
   `requestPermission` / `openSystemSettings` shape (cross-platform permission
   check/request/open-settings for microphone and screen recording), reused as
   the starting structure for this product's Phase 4 permission subsystem.
2. **Global-shortcut subsystem** — `kaipu-record`'s
   `src/main/shortcuts/global-shortcuts.ts` pattern (persisted shortcuts,
   re-registration after a window that suspends shortcuts is destroyed), reused
   as the starting structure for Phase 3.

Reuse means: read the named Kaipu files, adapt their _pattern_ (module shape,
registration lifecycle, IPC surface) into this product's own TypeScript,
crediting Kaipu and retaining an MIT notice where code is copied rather than
independently re-derived. This is explicitly **not** the clean-room restriction
that governs `cheating-daddy-cris` — direct copying with attribution is
permitted here, under MIT's own terms.

Every package/module reused this way is logged in `docs/provenance-ledger.md`
with source (`kaipu-record-monorepo`, path, commit if copied verbatim), licence
(MIT), and whether it was copied under licence or independently implemented
from the pattern.

**Not approved by this ADR, and requiring a separate decision if it comes up:**
anything else in Kaipu — its auto-update subsystem, telemetry/analytics
(`general-knowledge/desktop/analytics-and-flags.md` is the product-agnostic
reference for that, not Kaipu's code directly), its own product features, or
its `@kaipu/i18n` package (this product uses `@invisible-assistant/i18n`
instead — ADR-0004).

## Alternatives rejected

- **Blanket approval of all Kaipu code.** Rejected: O7 exists precisely because
  clean-room rule 5 wants per-package review, not a standing licence to import
  anything convenient. Scoping to the two subsystems the spec names keeps the
  provenance ledger meaningful.
- **Write both subsystems from scratch, ignore Kaipu.** Rejected: the spec
  explicitly recommends reuse ("rather than writing a third one") because Kaipu
  already solved the re-registration lifecycle bug class and the
  check/request/open-settings shape across platforms — redoing that work adds
  risk for no product benefit, and MIT permits exactly this.
- **Vendor Kaipu's files as a git dependency/submodule.** Rejected: this product
  is TypeScript/ESM on the Kaipu structure already; adapting the pattern inline
  keeps it consistent with this repo's own conventions (typed IPC contract,
  `register*` composition) rather than importing Kaipu's own boundary as-is.

## Consequences

- Phase 3 and Phase 4 read `kaipu-record-monorepo`'s named files as a permitted
  input before writing the equivalent subsystem here.
- `docs/provenance-ledger.md` gains rows for these two subsystems once Phase 3/4
  land, with a reviewer and date — required before Phase 10's attestation.
- Any MIT notice Kaipu's files carry is preserved in the corresponding new
  module's header comment.

## Non-goals

- Approving reuse of anything in Kaipu beyond the two named subsystems.
- Changing `kaipu-record`'s own code or licence.

## What would reopen this

- A product need for another specific Kaipu subsystem (e.g. its updater) —
  requires its own ADR under the same rule 5 process, not an extension of this
  one.
- Kaipu's permission or shortcut subsystems changing licence or being
  substantially rewritten upstream — re-review before pulling further changes.

## Amendment (2026-10-19): the updater

ADR-0061 approves one more Kaipu subsystem under rule 5: the auto-updater (`shared/updater-state.ts`
and the `main/updater/auto-updater.ts` adapter), adapted to Yui. Nothing else in Kaipu is approved
by it.

## Amendment (2026-10-27): Kaipu's repository name and licence

Two facts above changed. Kaipu Record is `niway-dev/kaipu-record`, and its licence moved from MIT
to AGPL-3.0-only on 2026-09-27 (it was MIT from its first commit on 2026-06-15, so MIT when the two
subsystems were copied on 2026-09-03). The code is the owner's own copyright, so reusing it here
does not depend on either licence; see [ADR 0086](0086-publish-the-repository-as-source-available-under-polyform-noncommercial.md).
The decision above is unchanged.

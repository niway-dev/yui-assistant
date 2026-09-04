# ADR 0006 — Start clean, no automatic data import (open decision O2)

- **Status:** accepted
- **Date:** 2026-09-03
- **Applies to:** profiles (Phase 6) and stored sessions (Phase 9)
- **Blocks:** Phase 6, Phase 9

## Context

`cheating-daddy-cris` stores profiles and sessions in its own config directory,
in two coexisting layouts (folder-per-session, and a legacy flat-file schema
migrated by `session-context-migrate.js`). `09-reimplementation-reference.md`
§7 frames the choice plainly: _"does it import existing profiles and sessions
from this app's config directory, or start clean? If it imports,
`session-context-migrate.js` and the legacy read paths come along and the new
app inherits two storage layouts on day one. If it does not, say so in the new
README and give users an export path first."_

`session-context-migrate.js` and the legacy read paths are themselves old-repo
implementation (`src/`), off-limits under ADR-0002's clean-room policy — writing
an importer for that exact format would mean studying code this project has
committed not to read.

## Decision

**Start clean. No automatic import of profiles or sessions from
`cheating-daddy-cris`'s config directory, ever, in this product.**

Phase 6 bootstraps its own default profiles (per the plan's own deliverable,
independent of the old app's format). Phase 9's session store begins empty.
The old application remains usable, unmodified, for as long as its owner wants
it; nothing in this product reads its files.

If migrating specific profile content is ever wanted, the path is manual and
user-driven: open the old app's profile markdown, copy the prose into a new
profile through this product's own editor (Phase 6) or directly onto disk —
both are plain markdown, so no importer is needed for that case. This is
explicitly not built as a feature; it needs no code.

## Alternatives rejected

- **Automatic import from the old config directory.** Rejected: requires
  reading and porting `session-context-migrate.js`'s schema knowledge and the
  legacy flat-file read path, which are old-repo implementation off-limits
  under ADR-0002. It would also mean carrying two storage layouts into a
  product whose Phase 9 design (append-only event log, session-as-folder) is
  deliberately a clean break from both of the old app's layouts.
- **An export tool built into the old app first.** Rejected as unnecessary
  scope: the old app's profiles are already markdown files a person can open
  and copy from directly; a dedicated exporter would be new feature work in a
  repository explicitly "closed for further feature work."
- **Best-effort format-sniffing import (accept either old layout, degrade
  gracefully).** Rejected: still requires knowing both legacy shapes well
  enough to parse them, which is the same clean-room problem as the first
  alternative, for a benefit (some sessions carried over automatically) that
  does not justify inheriting legacy read paths on day one.

## Consequences

- Phase 6's profile bootstrap and Phase 9's session store need no compatibility
  code for the old app's schemas — one storage layout from the first commit.
- The product's README states plainly that it starts with no data, and that
  moving specific profile content across is a manual copy of markdown files,
  not a supported import feature.
- `cheating-daddy-cris`'s own documentation already anticipated exactly this
  outcome (§7: _"give users an export path first"_ if not importing) — no
  further action is needed there since the old app stays usable as-is for
  anyone who wants to read their old data directly.

## Non-goals

- Building an export tool in `cheating-daddy-cris`.
- Any format compatibility with the old app's `config.json` / `preferences.json`
  / `credentials.json` split, or its `CONFIG_VERSION` reset-on-mismatch policy.
  This product's Phase 6–9 storage is designed independently (profiles as
  markdown folders per D7/D30; safeStorage for credentials per §6).

## What would reopen this

- A specific, concrete user request to carry over a non-trivial volume of old
  session history (not just a profile or two, which the manual path already
  covers cheaply) — would need a scoped, explicitly-approved one-time migration
  tool, reviewed against ADR-0002 before any old-repo code is read to build it.

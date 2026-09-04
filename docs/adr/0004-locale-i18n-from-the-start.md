# ADR 0004 — i18n from the start (open decision O5)

- **Status:** accepted
- **Date:** 2026-09-03
- **Applies to:** the desktop overlay product's renderer, main-process user-facing
  strings, and packaging metadata (`NS*UsageDescription` and equivalents)
- **Blocks:** Phase 1 (execution plan §8, O5)

## Context

`09-reimplementation-reference.md` §11 poses this as a one-time choice:
`cheating-daddy-cris`'s UI is English-only throughout; `kaipu-record` already
has a `@kaipu/i18n` package and Spanish `NS*UsageDescription` strings. "Decide
once, at the start — retrofitting i18n is expensive."

This repository already carries `packages/i18n` (use-intl, EN/ES catalogs, a
React provider and a non-React `core` export), kept specifically because
`apps/desktop`'s renderer, tray and settings already consume it (ADR-0001). The
package is not new work to acquire; it is already wired into the app this
product replaces the contents of.

## Decision

**i18n from the start**, reusing `@invisible-assistant/i18n` as-is rather than
introducing a second localization mechanism. English is the default/fallback
locale; Spanish ships as the second supported locale from Phase 1, since the
package's catalogs already carry both and the primary user is bilingual
(EN/ES). Every user-facing string the overlay renders — main-process error
copy, IPC-surfaced status text, onboarding, settings, packaging usage
descriptions — goes through the catalog from the first commit that renders it;
none are hardcoded English strings with i18n retrofitted later.

Scope: renderer UI strings and macOS `NS*UsageDescription`-equivalent metadata
(Phase 10). Model-facing content — `BASE_INSTRUCTIONS`, profile markdown, the
transcript, the digest prompt — is **not** localized by this decision; those are
product content the user writes and the model reads, not UI chrome, and
translation of _that_ content is Phase 12's separate, explicitly out-of-scope-
for-now capability.

## Alternatives rejected

- **English-only for v1, add i18n later.** Rejected on the spec's own stated
  cost ("retrofitting is expensive") and because the infrastructure is already
  present and already load-bearing elsewhere in this repo — deferring would
  mean deliberately not using something already built and tested.
- **A new i18n package scoped to just this product.** Rejected: `packages/i18n`
  already has the provider, the non-React core (needed for main-process strings
  the same way it already serves email/push copy in the Hono pattern's
  provenance), and EN/ES catalogs. A second mechanism would fragment locale
  handling across two Electron-adjacent surfaces in the same repo for no
  benefit.
- **More than two locales at launch.** Rejected as scope the product does not
  need yet; the catalog structure supports adding more without an architecture
  change, so this is not a one-way door.

## Consequences

- Every Phase 1+ deliverable that renders text (onboarding, settings, the live
  session thread, error/notice copy) budgets for a catalog key, not a literal
  string, from the first PR that introduces it.
- `packages/i18n`'s catalogs grow a new namespace for this product's strings,
  separate from the Hono pattern's, so the two apps' copy can evolve
  independently even though they share the loading mechanism.
- Phase 10's packaging work supplies EN/ES `NS*UsageDescription` strings (screen
  recording, microphone) instead of English-only ones.

## Non-goals

- Localizing model-facing content (profiles, transcripts, digests, prompts).
  That is Phase 12 (Translate) territory and has its own semantics to decide
  (O3), not this ADR's.
- Adding locales beyond EN/ES at this time.
- Per-profile or per-session locale switching. The renderer locale is a global
  preference, matching how `apps/desktop`'s existing settings already use
  `packages/i18n`.

## What would reopen this

- A real user base outside EN/ES speakers, which would justify the catalog
  investment beyond what "bilingual primary user" already covers.
- `packages/i18n`'s shape changing for the Hono pattern's needs in a way that
  stops fitting a main-process (non-DOM) consumer — would need its own ADR
  regardless of this product.

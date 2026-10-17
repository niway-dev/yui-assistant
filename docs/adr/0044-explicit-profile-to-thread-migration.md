# ADR 0044 — Profiles become threads and styles through an explicit, previewed, journaled migration

- **Status:** superseded by ADR-0048; replacement migration design and implementation pending. See
  `docs/specs/2026-10-16-meeting-threads-design.md` and `docs/plans/2026-10-16-meeting-threads.md`.
- **Date:** 2026-10-16
- **Spec:** `docs/specs/2026-10-16-meeting-threads-design.md` §7. **Depends on:** ADR-0042, ADR-0043. **Respects:** ADR-0006 (no automatic import), ADR-0028 (`userData` is pinned; data identity on disk does not move).

## Amendment (2026-10-16)

[ADR-0048](0048-profiles-are-reusable-help-threads-own-continuity.md) invalidates the profile-to-one-thread mapping and default-checked session assumption. A reusable helper may have served unrelated conversations. Explicit preview, confirmation, idempotence and crash recovery remain requirements, but this migration must not execute unchanged. The trigger is the corrected entity definition, not either original sync/transition-duration reopen condition. Original decision text is preserved below.

## Context

The owner's machine has real profiles with history, notes and checklists, and
sessions that point at them by `profileSlug`. ADR-0042 and ADR-0043 split a
profile into a thread (memory) and a style (instructions). Something has to
move the existing data, and two ADRs already say how this product treats
data movement: ADR-0006 refuses automatic import of another app's data and
asks for a user-driven path; ADR-0028 refused to relocate `userData` even for
a rename, because a migration "that partially runs, or runs twice" is a
failure mode worth not accepting.

The brief adds a product rule: existing profile history can contain unrelated
calls, so no call may be attached to a thread the owner did not confirm. And
the reserved `quick-call` profile exists only because every path was keyed by
a profile.

## Decision

1. **Nothing moves on launch.** While `userData/profiles/` holds any profile
   other than `quick-call`, Home and Meetings show one entry point, "Organise
   your profiles"; the Profiles screen becomes read-only. Ask and the digest
   keep reading profiles for sessions that still name one (dual read, one
   release).
2. **A preview per profile** (`meetings:migrate-preview`) shows exactly what
   will happen: the thread it becomes (same slug, same frontmatter), the
   style created from its instructions (or `general` when the body is the
   seed), the files that move, the open items taken from its newest digest,
   and every session that points at it, each one checked by default and
   uncheckable. The owner confirms per profile.
3. **Apply is journaled and idempotent** (`meetings:migrate-apply`):
   `userData/migrations/profiles-to-meetings.json` records
   `{ profile, step }` before each step (`style`, `meeting`, `files`,
   `sessions`, `done`). A step detects its own prior completion by its result
   and skips. The profile folder is removed only at `done`. Running apply
   twice does nothing the second time.
4. **Sessions are attached only as previewed.** A checked session gets
   `meetingSlug` written into its `session.json`; an unchecked one gets
   `meetingSlug: null` and keeps `legacyProfileSlug` so nothing is lost and
   nothing is inferred later. `profileSlug` is never rewritten on old
   records.
5. **`quick-call` is retired**, not migrated: its sessions become
   `meetingSlug: null`, the folder is removed after the journal confirms
   every session was rewritten. A quick call is then a first-class
   "no memory" session rather than a hidden profile.
6. **Same application, inside the pinned `userData`.** The per-folder moves
   stay under the directory ADR-0028 pins; ADR-0006 concerns another app's
   data and is not reopened. This ADR is the "scoped, explicitly approved"
   shape both ADRs said a data move would need.

## Alternatives rejected

- **Migrate silently on first launch after the update.** Zero friction.
  Rejected: it is exactly what ADR-0006 and ADR-0028 refused, it would attach
  unrelated calls to a thread, and a crash mid-way leaves a state nobody can
  read.
- **No migration: new threads start empty, old profiles stay as they are.**
  No data risk. Rejected: the owner's whole motivation is the history they
  already have; and two live storage layouts for ever is what ADR-0006
  avoided.
- **Copy instead of move, keep profiles as a backup.** Safer on paper.
  Rejected: two copies of `history.md` diverge the moment a digest lands, and
  a backup nobody deletes is a second source of truth.
- **One global "migrate everything" button without a per-profile preview.**
  Fewer clicks. Rejected by the brief's rule on ambiguous calls.

## Consequences

- One release ships with dual reads in Ask, the digest and History. PR 6 of
  the spec's plan removes them once the owner's journal says `done` for every
  profile.
- `readSessionMetadata` normalises old records through the journal: a
  `profileSlug` resolves to `meetingSlug` only for a profile the journal
  marks `done`.
- The `QUICK_CALL_SLUG` constant and `useProfiles`'s hiding logic go away
  with PR 6.
- A profile created by hand after the migration makes the entry point
  reappear; it is migrated the same way, never automatically.

## Non-goals

- Importing anything from outside this app's `userData` (ADR-0006 stands).
- Re-digesting old sessions, or rewriting old `history.md` headings.
- Merging two profiles into one thread; that is an assign-sessions action
  after the migration, with its own preview.

## What would reopen this

- A second machine or a sync target appears; then the journal format and the
  "same application" assumption need a design that covers two copies of
  `userData`.
- The dual-read period has to outlive one release because the migration
  cannot be run (for example, a profile the journal cannot finish); then the
  fallback becomes a documented permanent path rather than a transition.

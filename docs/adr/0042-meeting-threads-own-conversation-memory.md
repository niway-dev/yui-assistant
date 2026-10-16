# ADR 0042 — A meeting thread owns conversation memory, as a folder of markdown

- **Status:** partially superseded by ADR-0048; retained principles remain design-only, not implemented by this documentation change. See
  `docs/specs/2026-10-16-meeting-threads-design.md` and `docs/plans/2026-10-16-meeting-threads.md`.
- **Date:** 2026-10-16
- **Spec:** `docs/specs/2026-10-16-meeting-threads-design.md`. **Builds on:** ADR-0019 (a digest resolves against its own session), ADR-0028 (`userData` is pinned). **Related:** ADR-0043, ADR-0044, ADR-0045.

## Amendment (2026-10-16)

[ADR-0048](0048-profiles-are-reusable-help-threads-own-continuity.md) preserves thread-owned memory, provenance and local file storage, but replaces the ownership and launch assumptions: profiles retain reusable references/checklists, sessions choose a profile independently of their optional thread, and the profile editor is not retired. The original decision below is preserved; the replacement spec governs conflicts. This is an owner-corrected entity definition, not a claim that the original scale/parser/project-memory reopen conditions occurred.

## Context

Today a profile folder carries two unrelated things: how Yui should answer
(`profile.md`'s body, `confidential`, `model`) and which calls share memory
(`history.md`, `checklist.md`, `context/*.md`, and every session whose
`profileSlug` points at it). The owner's real pain is daily and fortnightly
recurring meetings: before the next one they want what was left open, what
was decided and their own notes, without opening old calls. The 15 Oct brief
(#142) separates the two roles, and the owner confirmed it on 2026-10-16:
"thread será el que maneje una serie de cosas como reuniones y demás".

Two constraints frame the storage question. The owner ruled out a database
("no tenemos una base de datos que usar", and none is wanted). And the
product's existing contract is that profiles and sessions are human-readable
files under `userData`, written atomically with revisions, with unknown
frontmatter preserved; `docs/execution-plan.md` D7/D30 and `profile.ts`'s
module doc are explicit about it.

One naming hazard: `thread:*` already names the live session event log
(`shared/types/thread.ts`, `IPC_CHANNELS.threadGetEvents`,
`features/thread/thread-view.tsx`).

## Decision

1. **A meeting thread is the only owner of conversation memory.** It is a
   folder `userData/meetings/<slug>/` with `meeting.md` (name, style,
   confidential, model, context body), `checklist.md`, `context/*.md`,
   `history.md`, `memory.md` and `prepare.md`. A session names its thread in
   `session.json` (`meetingSlug`, `null` for a quick call). Digests append to
   the thread named by the digested session's own record, extending ADR-0019
   from "which provider" to "which memory".
2. **`memory.md` is the reviewed state**, two sections (`## Open items`,
   `## Decisions`), one bullet per item with provenance in an HTML comment
   (`since`, `session`, `owner`, `resolved`, `current`). It is bounded on
   write (40 open items, 40 decisions, newest 20 resolved) so the prompt
   prefix cannot grow without bound, the same reason D17 trims `history.md`.
3. **Assist's stable prefix reads memory before raw history:** style
   instructions → thread context → `memory.md` → reference notes → the last
   five `history.md` entries. `history.md` keeps twenty entries on disk. N8
   is unchanged: nothing in the prefix depends on the clock or the
   conversation; notes written during the call go in the volatile suffix.
4. **Code, IPC and disk use `meeting`/`meetings`; the UI says "thread" and
   "Meetings".** The word "thread" stays reserved in code for the live event
   log it already names.
5. **No database.** Listing and counts (`meetings:list`) are computed from
   directory listings, `memory.md` and the sessions index, never from note
   contents, which is the same discipline the profiles brief asked for.

## Alternatives rejected

- **Keep the profile as the series** (brief #141, "profile is the series").
  Cheapest, and it was the parked design. Rejected because a shared response
  style (two clients, one "Sales" posture) then shares one memory, and the
  owner explicitly wants the two apart.
- **A SQLite or JSON database for memory and items.** Would make queries
  trivial and bounded reads easy. Rejected by the owner, and it would make
  the memory the one part of the product a person cannot open in a text
  editor; every other artifact is markdown or small JSON.
- **Memory as a structured JSON file instead of markdown.** Easier to parse,
  safer to bound. Rejected: the owner edits these files by hand and reads
  them in a notes app; provenance in HTML comments keeps the visible text
  plain while remaining parseable. If hand edits turn out to corrupt it in
  practice, the reopen condition below applies.
- **Derive memory at read time from the twenty digests, no file.** No new
  writer, nothing to migrate. Rejected: there is no place to resolve an item,
  record a decision's status or keep a person's correction, and the prompt
  would carry all twenty digests for ever.
- **Reuse the word "thread" in code.** Rejected for the aliasing hazard above.

## Consequences

- A second folder family under `userData` and a second set of `*:list/get/…`
  channels mirroring `profiles:*`. During one release both are read (ADR-0044).
- The digest gains a thread-aware append and a quick-call branch that writes
  into the session only.
- `frontmatter.ts` gains a fourth managed key, `style`; old `profile.md` files
  keep parsing because unknown keys are preserved.
- Home and History become thread-first; the profile editor is retired after
  the migration (ADR-0044).
- Prompt size per Ask changes shape: fewer raw digests, one bounded memory
  block. Measure on a real thread in PR 2 before tuning the five-entry window.

## Non-goals

- Project-level memory shared by several threads, cross-thread retrieval,
  transcript full-text search, cloud sync, team sharing.
- Any automatic extraction beyond parsing the digest's own sections.

## What would reopen this

- The owner wants memory across several meetings of one project; then a
  folder above threads is designed, not a database.
- Hand edits of `memory.md` break the parser often enough that the review
  flow becomes unreliable; then the provenance moves to a sidecar JSON next
  to a plain markdown view.
- Thread counts or memory sizes make per-call directory reads measurably slow
  (over ~50 ms for `meetings:list` with 20 threads); then an index file is
  added, still not a database.

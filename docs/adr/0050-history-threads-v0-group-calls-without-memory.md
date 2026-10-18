# ADR 0050 — History threads v0: group calls, without memory

- **Status:** accepted; core storage (`packages/overlay-core` `meetings.ts`, `session-store.ts`), IPC
  and the History UI (threads, Not in a thread, selection, assign, delete) implemented. Copy thread and
  Summarize missing land in the last PR of the same plan. Not verified in the running app.
- **Date:** 2026-10-17
- **Plan:** [History threads v0](../plans/2026-10-17-history-threads-v0.md) (deleted by the
  shipping PR; git keeps it).
- **Relates to:** [ADR-0042](0042-meeting-threads-own-conversation-memory.md) (reuses its folder and
  field names, none of its memory), [ADR-0048](0048-profiles-are-reusable-help-threads-own-continuity.md)
  (no migration, no mapping by profile).

## Context

History holds dozens of test calls mixed with a few real work meetings, and there is no way to
relate the real ones or remove the noise. The full threads design (memory, notes, review, launching
into a thread) is still undecided. Waiting for it blocks a demo, but one part needs no memory
decision: grouping calls under a name.

## Decision

1. A thread in v0 is a name and the calls that point at it. Nothing else.
2. On disk the code name stays "meeting" (the UI says Thread), so `thread:*` keeps meaning the live
   event log: `userData/meetings/<slug>/meeting.md` with frontmatter `name` and `createdAt` (epoch
   ms), written atomically and revisioned like `profile.md`. Unknown frontmatter lines round-trip.
   The slug is derived once from the name, made unique with `-2`, `-3`, …, and never changes on
   rename.
3. Membership is one optional field on the session: `session.json` `meetingSlug: string | null`.
   Absent or `null` means "Not in a thread". There is no list of ids on the thread, so a call
   cannot be in two threads and the two sides cannot disagree.
4. Deleting a thread first sets `meetingSlug: null` on its calls, then removes only the thread
   folder. It never deletes or rewrites a call's events, transcript or digest.
5. Every slug and session id that reaches these functions is validated as one plain path segment;
   `..`, separators, absolute paths and empty values are rejected before any filesystem access.
6. No memory: Ask, digests and prompts are unchanged and do not read a thread. No migration: every
   existing call starts unassigned (ADR-0048: a shared profile is not evidence of a shared story).

## Alternatives rejected

- **Membership list in `meeting.md`:** two places to keep in sync; deleting or moving a call would
  need to edit the thread too.
- **Group by profile:** ADR-0048 rejects it; unrelated customers share a profile.
- **Wait for the full design (#144):** blocks the demo for a part that does not depend on it.
- **A database or index file:** the folders are already the source of truth and the volume is
  dozens of calls.

## Consequences

- A later memory design can add `meeting.md` body sections and thread-owned files under the same
  folder without migrating membership.
- Deleting a thread is cheap and safe for calls, but it is not undoable: the name and creation date
  are gone (the calls remain, unassigned).
- A crash between unassigning calls and removing the folder leaves an empty thread with no calls;
  deleting it again completes the job.

## Non-goals

Memory, notes, review, carried items, launching a call into a thread, changing Ask or digest
behavior, profile-to-thread links, automatic assignment, migration, sync.

## What would reopen this

Deciding the memory model for threads (ADR-0042/0048 follow-up), or a need to move
memory-contributing calls between threads: that needs its own lifecycle design, not this grouping.

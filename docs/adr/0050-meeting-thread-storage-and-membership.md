# ADR 0050 — Meeting thread storage and session membership

- **Status:** in force on `feat/meeting-threads` (not on `main` until that branch merges). Not verified live.
- **Date:** 2026-10-16
- **Implements part of:** [ADR-0048](0048-profiles-are-reusable-help-threads-own-continuity.md) and [the profiles, threads and launch spec](../specs/2026-10-16-profiles-threads-and-session-launch.md) — its open question "exact persistence/IPC schema".
- **Supersedes:** nothing. The storage sections of ADR-0042 and the journaled migration of ADR-0044 were already set aside by ADR-0048.

## Context

ADR-0048 decided that a session records one profile and zero or one thread, that ungrouped is a valid permanent state, and that existing calls are never assigned to a thread because they share a profile. It left the schema open. The owner asked for real threads now: every existing call starts in "Not in a thread", the person creates threads and assigns calls by hand.

The app already stores a session as a folder with an atomic, revisioned `session.json` (D26, `session-store.ts`), a profile as a folder of Markdown files, and per-session state such as the checklist as a small JSON file beside it. There is no database (ADR-0048 non-goal).

## Decision

1. **Membership lives on the session.** `session.json` gains an optional `threadId`. Absent or `null` means "Not in a thread". Assigning, moving or removing a call is one atomic write of that file (`setSessionThread`), and nothing else in it changes — date, profile, settings and digest stay as recorded.
2. **One JSON file per thread.** `<userData>/meeting-threads/<threadId>/thread.json`, `{ version: 1, thread }`, written with the same write-then-rename, revision-checked primitive as every other store (`writeAtomicRevisioned`). The thread holds its name, default profile, preparation draft, and its hand-kept memory: commitments (`open`/`resolved` with `resolvedAt`), decisions (`origin: manual | proposal`) and proposals, each item with an optional source session. All edits run on one queue in `MeetingThreadStore`.
3. **Profile default threads live with the threads, not the profile.** `meeting-threads/profile-default-threads.json` maps a profile slug to a thread id. A shortcut whose thread is gone reads as none.
4. **Migration is the absence of a field.** Sessions written before threads have no `threadId` and read as "Not in a thread". No file is rewritten, no preview or journal is needed, because nothing is assigned.
5. **The preparation hand-over is copy, then clear.** At Start with a thread, main reads the draft, writes it into the new session's first `session.json` write (`preparation`), and only then clears the thread's draft — and only if it is still exactly the text that moved. A failed clear leaves the text in both places; nothing is lost.
6. **Named "meeting thread" in code and IPC.** `meeting-threads:*` channels, `MeetingThread` types, `meeting-threads/` on disk, because `thread` already names the live session's event log (`thread:*`, `thread.ts`). The UI says "thread".
7. **A call that is a source stays put.** Moving or removing a call is refused while its current thread's memory names it as a source, and while the call is still running. The edit rules (Resolve and Undo, Accept moves a proposal into decisions, Dismiss removes only the proposal) are pure functions in `src/shared/types/meeting-threads.ts`, shared by the store and the renderer test fake.

## Alternatives rejected

- **Membership as a list of session ids in the thread file.** Makes "zero or one thread" an invariant two files must keep in step, and an assignment two writes that a crash can split. The session field makes the invariant structural.
- **One `threads.json` for every thread.** Simpler to list, but every edit rewrites every thread, and a thread cannot later hold its own references folder (spec §1) without a second layout.
- **Default thread in the profile's frontmatter.** Where the spec's ownership table puts it, but it would route a launch shortcut through the profile document's revisioned autosave (D30) and its editor while that editor is being restyled; a dangling id would also live inside user-edited Markdown. Revisit if profiles move to a structured file.
- **A migration pass writing `threadId: null` into every session.** Touches every record for no information; absence already says it.
- **A SQLite database.** A non-goal of ADR-0048; the data is small and per-thread.

## Consequences

- History groups by `threadId` only; the by-profile grouping is gone. Listing threads reads one small file per thread.
- `CurrentSession` and `session:start` carry the thread (`SessionLaunch`), so a session's thread is fixed at Start like its profile.
- Thread memory is written only by a person (add, Resolve, Accept, Dismiss). Nothing generates proposals from summaries yet, and Ask does not read thread memory yet; the profile's `history.md` is still read and appended to (spec §10 is not implemented).
- Deleting a thread is not offered; a session naming a missing thread reads as "Not in a thread".

## Non-goals

Automatic matching, cross-thread memory, thread references or context files, a thread "local only" restriction, carried commitments into a session's checklist, session notes, summary-generated proposals, thread deletion, and cloud sync.

## Reopen conditions

- A thread needs to be deleted or merged, or a source call needs to move: design what happens to memory that cites it first.
- Profiles move to a structured file, or the default-thread shortcut needs to travel with an exported profile.
- Thread count or item count makes one file per thread slow to list (hundreds of threads, or lists near the 500-item cap).

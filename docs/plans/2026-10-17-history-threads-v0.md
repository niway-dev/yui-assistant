# History threads v0 — group, read, clean up, export

Working document and execution prompt. The PR that ships it deletes this file; git keeps it.
Backlog: #144 (full threads design, still open — see the 2026-10-17 comment). Depends on #168
(per-call `digest.md`, Summary/Transcript sections, Copy transcript).

## Why this exists

The owner wants to demo Yui now. History holds dozens of test calls mixed with a few real work
meetings, and there is no way to delete the tests or relate the real ones. The full threads design
(memory, notes, review, launch into a thread) is undecided. v0 ships the part that needs no memory
decision: **group calls into threads, read them, delete what is noise, and copy a thread out as a
document.** It may look plain; it must work.

Measured on the owner's dev data folder (2026-10-17): 38 calls, all on one profile; 27 under two
minutes; 8 with no speech; 18 failed and 17 complete digests.

## Scope

### In

1. **Threads as a grouping only.** A thread has a name and its calls. Nothing else.
   - Disk: `userData/meetings/<slug>/meeting.md` with frontmatter `name`, `createdAt` (the code/disk
     name from ADR-0042, so `thread:*` stays the live event log). Written with `profile.ts`-style
     atomic, revisioned writes; unknown frontmatter round-trips.
   - Membership lives on the session: `session.json` gains optional `meetingSlug: string | null`.
     Absent or `null` = "Not in a thread". One source of truth; no list of ids on the thread.
   - Every existing call starts as "Not in a thread". No migration, no mapping by profile (ADR-0048).
2. **IPC** (main validates every id; renderer never touches paths): `meetings:list`,
   `meetings:create {name}`, `meetings:rename {slug, name}`, `meetings:delete {slug}` (unassigns its
   calls, deletes only the thread folder, never a call), `session:assign-meeting {sessionIds[],
meetingSlug | null}`, `session:delete {sessionIds[]}` (refuses the active session; uses
   `deleteSession(..., { confirmed: true })` only after the renderer's confirmation).
3. **History left column** replaces "By profile / Quick calls" with **Threads** (name, "{n} calls")
   and **Not in a thread** (count, "Calls kept as they are. Assign later if you want."), plus
   **New thread**. Each call row still shows its profile in the meta line.
4. **Not in a thread view.** Calls newest first, each with a checkbox, date, duration, profile,
   digest badge. Toolbar: **Add to thread…** (picker: existing threads + "New thread…") and
   **Delete…** for the checked calls. A toggle **Hide calls under 2 minutes** (default on, with the
   hidden count shown, so nothing disappears silently).
5. **Thread view.** Title (rename in place), "{n} calls", calls **oldest first** so it reads as a
   thread. Each call card shows its Summary inline (the #168 section) and opens to its Transcript.
   Per call: **Remove from thread**. Thread actions: **Copy thread** and **Delete thread…**.
6. **Copy thread** puts one markdown document on the clipboard: `# <thread name>`, then per call
   `## <date> · <time> · <profile>` and its summary (or a one-line note when it has none). A second
   action **Copy thread with transcripts** appends each call's transcript (the #168 format) under
   its summary. This is how the owner turns calls into documents.
7. **Summaries for older calls.** A call whose digest is `complete` but has no `digest.md` (it was
   summarized before #168) gets **Summarize again**, which resets its digest to a fresh cycle and
   reruns it. In the thread view, **Summarize missing (n)** queues every such call plus every
   failed one in the thread, one after another (reuse `redigestFailed`'s sequential runner).
8. **Delete confirmation** is an in-app dialog (no native `confirm()`), naming how many calls and
   that their transcript, summary and screenshots are removed from this Mac.

### Out (say so in the docs; do not build)

- Thread memory of any kind. Ask and the digest behave exactly as today (Ask still reads the
  profile's `history.md`; the digest still appends to it). The UI must not imply a thread gives
  Yui memory: thread view footer "Threads group calls. Yui does not use them as memory yet."
- Starting a call inside a thread (Home is unchanged), session notes, preparation, suggestions and
  review, call rename, search, local-only restrictions, profile changes.

## Ground rules

- Follow `CLAUDE.md` "Docs track the code": update `desktop/flow/ending-a-session.mdx` (History) and
  `desktop/flow/index.mdx` (folders, IPC, vocabulary: Thread = grouping only in v0). Never claim
  memory.
- One small ADR for the v0 storage choice (thread folder + `meetingSlug` on the session) and its
  relation to ADR-0042/0048; it must state that memory is not decided and what would reopen it.
- i18n: every string in `packages/i18n/messages/en.json` and `es.json`.
- `bun run verify` green and the full desktop and overlay-core suites green at every commit.
- Tests first, named after the failure they prevent:
  - F1 deleting a thread deletes or edits a call's events, transcript or summary
  - F2 a call assigned to two threads at once, or lost from both after a move
  - F3 `session:delete` removes the active session, or runs without the renderer's confirmation
  - F4 an id from the renderer resolves outside `sessions/` or `meetings/` (path traversal)
  - F5 "Hide calls under 2 minutes" hides a call without the hidden count saying so
  - F6 Copy thread drops a call, reorders calls, or includes another thread's call
  - F7 "Summarize again" fires concurrent model calls instead of one after another
  - F8 any UI copy claims a thread gives Yui memory

## Suggested PR order

1. `feat(overlay-core): meeting documents and session membership` — `meetings.ts` (create, list,
   rename, delete), `meetingSlug` on `SessionMetadata`, `assignSessionsToMeeting`; ADR. Tests F1, F2, F4.
2. `feat(desktop): meetings and session delete IPC` — channels, preload, types, fake API. Tests F3, F4.
3. `feat(desktop): History by thread` — left column, Not in a thread view with select/assign/delete
   and the short-call filter, thread view, Remove from thread. Tests F2, F5, F8.
4. `feat(desktop): copy a thread and summarize older calls` — Copy thread (± transcripts),
   Summarize again / Summarize missing. Tests F6, F7. Docs. Delete this plan.

## Done when (owner can demo)

1. Delete the test calls in a few clicks without touching the real ones.
2. Create "Weekly with my team" (or similar), add the real calls to it, open it, read each call's
   summary in order.
3. Click Copy thread, paste into a document: every call, in order, with its summary.
4. Older summarized calls show their summary after "Summarize missing" with a working provider.

## Execution

Implementer and reviewer agents run on Sonnet (global `CLAUDE.md`); the orchestrating session
announces each dispatch and its model. Check live in the running app before claiming step 1–4.

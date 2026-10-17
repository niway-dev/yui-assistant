# Meeting threads — implementation plan (revised 2026-10-16)

Working document. The PR that ships the last step deletes it; git keeps it. The
earlier version of this plan (minimal styles, profile-to-thread migration,
`meeting`/`style` documents in `overlay-core`) was superseded by ADR-0048 and is
in git history.

Spec: [Profiles, threads, and frictionless session launch](../specs/2026-10-16-profiles-threads-and-session-launch.md).
ADRs: [0048](../adr/0048-profiles-are-reusable-help-threads-own-continuity.md)
(direction), [0050](../adr/0050-meeting-thread-storage-and-membership.md)
(storage and membership). Backlog: #144. Visuals: Claude Design "App 1 Home v2"
(History by thread, Home's Thread field and Recent threads, Add to thread,
Profiles' Default thread).

## Ground rules

- Every existing session stays "Not in a thread" until a person assigns it. No
  assignment by profile, no automatic matching (ADR-0048 decision 4).
- Thread memory changes only by a person: add, Resolve (with Undo), Accept,
  Dismiss. Generated items arrive as proposals and are never auto-accepted.
- Ids that cross IPC are validated in main (`isMeetingThreadId`, session-id
  shape); renderer never touches Node. Writes are atomic and revisioned.
- Docs track the code: flow pages, ADR status lines, the spec banner and
  `docs/progress.md` move in the same PR.

## Step 1 — threads, membership, hand-kept memory (built on `feat/meeting-threads`)

- `session.json` gains `threadId` and `preparation`; `setSessionThread`.
- `MeetingThreadStore` (`main/meeting-threads/`), `meeting-threads:*` IPC,
  preload bridge, `DesktopApi.meetingThreads`, pure edit rules in
  `shared/types/meeting-threads.ts`.
- `session:start` takes `{ threadId }`; preparation copied into the session,
  then cleared from the thread.
- History by thread (threads list, Not in a thread, search, thread detail,
  Add to thread / Move, preparation autosave); Home Thread field, Recent
  threads, Continue; Profiles Default thread.

## Step 2 — legacy profile history (spec §10, one release)

- Stop appending digests to the profile's `history.md`; store the summary text
  with the session (`summary.md` or a field in `session.json`) and show it in
  the call's Summary card.
- In the same change, remove `history.md` from every Ask/recap prompt and show
  it read-only in Profiles with the spec's copy.
- Tests: digest writes only the session; payload assembly never includes
  `history.md`.

## Step 3 — Ask reads the thread (spec §13)

- Stable block: thread decisions and open commitments (reviewed memory), then
  bounded latest session summaries of the thread, each with its source; nothing
  of any thread when the session has none.
- Snapshot the thread's memory at Start so the stable prefix stays stable while
  someone edits the thread during the call.

## Step 4 — suggestions from summaries (spec §14 step 4)

- Ask the digest for structured candidates (agreements, open items) and store
  them as proposals on the session's thread with the session as source; a call
  added later to a thread exposes its stored candidates for review.
- A failed summary yields no proposals (spec §7 item 9).

## Step 5 — carried commitments and session notes

- "Bring to this call" on Home: selected open commitments become carried rows
  in the session checklist with their source; "Addressed in this call" marks
  the row and queues a resolve proposal (never resolves).
- Session notes (single record, autosaved) — then the preparation moves into
  notes instead of the session record.

## Later

Local-only restriction on threads and sessions (spec §6), thread references and
context, deleting/merging threads and moving source calls (ADR-0050 reopen
conditions), editable call titles.

# Audit — Meeting threads: logic and local storage (2026-10-17)

**Branch** `feat/home-v2-design` · **Head** `9160a77` · **Status of this document:** reviewed
**Method.** A Sonnet subagent read the code and drafted findings with `path:line` citations
(`raw/threads.md`). Fable then re-read every cited line for the high and medium findings and
either confirmed, downgraded or rejected them. Nothing was run and nothing was checked in the
running app; "confirmed" below means "the code does this", not "it was reproduced live".

**Scope.** Meeting threads (ADR-0042/0048/0050: continuity memory across calls) and, briefly, the
in-session thread (the live Ask timeline: `events.jsonl`, screenshots, evidence).

## Verdict in one minute

- **The feature's promise is not delivered yet, and the code is honest about it:** Ask does not
  read thread memory, the per-profile `history.md` is still read and written, and the preparation
  reaches no live surface. ADR-0048's amendment says read and write of `history.md` must stop
  together "in the same release"; the spec calls §10 a release gate. Either ship §10 + §13 or
  change the UI copy so nothing claims threads isolate memory. This is the owner's call (Q1).
- **One real bug in the normal flow:** a profile's default thread is applied only when the person
  clicks a profile, not for the profile Home auto-selects. Starting from the auto-selected profile
  lands the call in "Not in a thread" (F4).
- **Storage is sound for the happy path** (atomic rename, revision check, serialised queue, id
  validation, legacy sessions untouched) but **errors are not surfaced**: an I/O error during
  preparation autosave leaves "Saving…" forever (F6), a >10 000-char preparation is rejected with no
  message and lost on leaving the page (F7), and one corrupt `session.json` blanks History and every
  thread's call list (F9).
- Memory items cannot be edited or deleted, and any item that cites a call pins that call to the
  thread for good (F8). Decide whether that is acceptable for the release.

## How it works today (verified)

| Piece                                   | Where                                                                                    | Note                                                                                                                                 |
| --------------------------------------- | ---------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| Wire types, IPC guards, pure edit rules | `apps/desktop/src/shared/types/meeting-threads.ts`                                       | `applyThreadEdit`, `sanitizeMeetingThread`, `isThreadEdit`                                                                           |
| Store, one promise queue                | `apps/desktop/src/main/meeting-threads/meeting-thread-store.ts`                          | read → modify → write with the revision just read                                                                                    |
| Thread file                             | `userData/meeting-threads/<t-uuid>/thread.json` = `{version: 1, thread}`                 | `load` returns `null` on parse error, wrong version or id mismatch                                                                   |
| Profile shortcuts                       | `userData/meeting-threads/profile-default-threads.json`                                  | pruned to existing threads on read                                                                                                   |
| Membership                              | `threadId` on `userData/sessions/<id>/session.json` via `setSessionThread`               | not stored in the thread                                                                                                             |
| Atomic write                            | `packages/overlay-core/src/atomic-file.ts:118-139`                                       | read, compare hash revision, write `.tmp-<hex>`, `rename`; no `fsync`                                                                |
| Launch hand-off                         | `apps/desktop/src/main/ipc/session.ipc.ts:135-162`                                       | read preparation → `startSession` writes it into `session.json` → `clearPreparation` only if unchanged; a clear failure is swallowed |
| Renderer                                | `features/threads/*`, `features/home/home-page.tsx`, `features/history/history-page.tsx` | preparation autosaves 600 ms after typing stops                                                                                      |

Nothing in `apps/desktop/src/main/ai`, `ask.ipc.ts` or `context-preparation.ts` reads a thread,
a memory item or a session's `preparation` (grep on 2026-10-17: zero readers outside the store,
session store and the two renderer pages).

## Findings

| ID                     | Severity                 | Reviewer verdict                      | Title                                                                                                 |
| ---------------------- | ------------------------ | ------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| F1                     | high (release gate)      | confirmed                             | `history.md` still read by Ask and appended by the digest, so two threads on one profile share memory |
| F2                     | high (feature gap)       | confirmed                             | Ask does not read thread memory; the memory is write-only                                             |
| F3                     | high (copy vs behaviour) | confirmed                             | Preparation moves into `session.json` where only History and the Home preview read it                 |
| F4                     | high (bug)               | confirmed                             | Default thread not applied to the auto-selected profile                                               |
| F5                     | medium                   | confirmed mechanism, trigger unproven | Two overlapping `session:start` calls create two sessions                                             |
| F6                     | medium                   | confirmed                             | Store I/O errors throw through IPC; the preparation badge sticks on "Saving…"                         |
| F7                     | medium                   | confirmed                             | Preparation over 10 000 chars is rejected silently and lost on leaving                                |
| F8                     | medium (product)         | confirmed                             | Memory items cannot be edited/deleted; a citing item pins its call forever                            |
| F9                     | medium                   | confirmed                             | One unparseable `session.json` throws out of `listSessions`                                           |
| F12                    | medium                   | confirmed                             | An unloadable `thread.json` vanishes silently; its calls can be detached for good                     |
| F15                    | medium (rare)            | confirmed                             | Manual screenshot appends to the unbound event log; can land in the next session                      |
| F10                    | low-medium               | hypothesis                            | No `fsync` before `rename`; zero-length file possible after power loss                                |
| F11, F13, F14, F16–F20 | low                      | confirmed / hypothesis as in raw      | See `raw/threads.md`                                                                                  |

### F1 — `history.md` is still per profile (release gate per the spec)

- **Where:** `apps/desktop/src/main/ai/ask-session.ts:288-290` and `:307-309` (read, placed in the
  stable prefix as `### History`); `packages/overlay-core/src/digest.ts:289` (append);
  `docs/specs/2026-10-16-profiles-threads-and-session-launch.md:156,168`;
  `docs/adr/0048-…md:58,65` (amendment: "reads and writes change in the same release"; "not yet
  implemented").
- **What fails:** two calls on the Sales profile in different threads both feed the same
  `profiles/sales/history.md` (last 20 digests), and every Ask on either thread gets both. Spec §7
  acceptance 2 fails.
- **Fix:** ship spec §10 in one change: stop reading in `ask-session.ts`, stop appending in
  `digest.ts`, store the summary on the session. Until then, remove any "threads isolate memory"
  wording from UI and docs.
- **Reviewer note:** confirmed. Overlaps with the profiles audit (F6 there) and the long-calls audit
  (uncapped prefix). Treat as one work item.

### F2 — Ask does not read thread memory

- **Where:** absence confirmed by grep across `main/ai/*`, `ask.ipc.ts`, `context-preparation.ts`;
  stable prefix inputs are only instructions + notes + history + checklist
  (`ask-session.ts:298-312`).
- **What fails:** "what did we agree?" on a continued call is answered without the thread's
  decisions or commitments while History shows them as reviewed memory.
- **Fix:** spec §13 stable-part items 3–4, in the same change as F1.

### F3 — The preparation is promised live but is only visible in History

- **Where:** copy `packages/i18n/messages/en.json:1136-1137` ("Moves into this call at Start");
  readers of `session.preparation`: `features/history/history-page.tsx` and
  `features/threads/thread-launch-field.tsx` only.
- **What fails:** the person writes "Ask about the budget", presses Start, and the text leaves the
  thread and appears nowhere during the call.
- **Fix:** either feed it to the live panel and to Ask's variable part (spec §13), or change the copy
  to "Saved on this call's record; visible in History after the call".

### F4 — Default thread not applied to the auto-selected profile

- **Where:** `features/home/home-page.tsx:123` (`useState(NO_THREAD)`), `:399-404` (shortcut applied
  only inside `selectProfile`); `features/home/use-session-draft.ts:80-83` picks `profiles[0]` via
  `setProfileSlugState`, bypassing `selectProfile`. The test in `home-threads.test.tsx` clicks a
  profile first, so it never exercises the auto-selection path.
- **What fails:** Sales is first, has default thread "Acme renewal"; Home opens with Sales selected
  and Thread = "Not in a thread"; Start records the call outside the thread.
- **Fix:** derive the shortcut in an effect keyed on `(selection, profileDefaults, threadExplicit)`;
  add a test that renders Home with a default for the auto-selected profile.
- **Reviewer note:** confirmed by reading both files; this is the one clear bug in the normal flow.

### F5 — Double `session:start` window

- **Where:** `main/session/session-manager.ts:447` (check) … `:452` (`await createSession`) …
  `:462` (assign). The thread path adds `await options.threads.readPreparation` before it
  (`session.ipc.ts:141`).
- **What fails:** two starts in flight both pass the check; two session folders; the first stays open
  forever with no digest; `onStarted` fires twice (engine started twice).
- **Fix:** set a synchronous `starting` flag (or keep the pending promise) at the top of
  `startSession` and refuse a second call while set.
- **Reviewer note:** mechanism confirmed; whether a user can trigger it depends on the renderer
  guard, which is React state. Cheap to close.

### F6 — I/O errors are not turned into results; "Saving…" sticks

- **Where:** `main/ipc/meeting-threads.ipc.ts:72` (`return announce(await store.edit(...))`, no
  try/catch, while `:27-32` promises a `MeetingThreadResult` on refusal);
  `features/threads/thread-detail.tsx:414-423` (`await edit(...)` then `dirty.current = false;
setState(...)`, nothing on rejection).
- **What fails:** disk full / `EACCES` / `RevisionMismatchError` while typing a preparation leaves
  the badge on "Saving…" with no Retry (Retry renders only for `state === "error"`).
- **Fix:** add an `io` error kind, wrap the IPC handlers, and try/catch in `PreparationEditor.save`.

### F7 — Guard rejects a long preparation while the rule would truncate it

- **Where:** `shared/types/meeting-threads.ts:142-143` (guard: `length <= MAX`) vs `:225`
  (`slice(0, MAX)`); textarea has no `maxLength`; the error message is never displayed.
- **What fails:** paste 12 000 chars → every autosave fails ("Not saved", Retry fails the same way);
  leaving the thread flushes once more and the text is gone.
- **Fix:** `maxLength` on the textarea, show `result.error.message`, and make guard and rule agree.

### F8 — Memory items are permanent

- **Where:** `ThreadEdit` has no edit-text/delete-item variant (`meeting-threads.ts:73-81`);
  `threadCitesSession` counts every kind and status (`:282-286`); refusal at
  `meeting-thread-store.ts:135-145`.
- **What fails:** a typo or a wrong source call cannot be corrected; the cited call can never be
  moved; a double Enter in `ItemAdder` adds a permanent duplicate.
- **Fix:** `edit-item` / `delete-item` edits on the same queue; deleting an item releases its call.
- **Reviewer note:** this is a product decision as much as a bug; ADR-0050's reopen condition reads
  as if deferred on purpose. Needs the owner (Q3).

### F9 — One corrupt `session.json` blanks History

- **Where:** `packages/overlay-core/src/session-store.ts:198` (`JSON.parse` with no try/catch),
  used by `listSessions` at `:331`; callers include `session.ipc.ts` History list and
  `main/index.ts:438` (`void sessionManager.resumePendingDigests()`, an unhandled rejection).
- **What fails:** an empty or truncated file makes `session:list-history` reject; History and every
  thread's call list show empty; no digest resumes at launch.
- **Fix:** return `null` and log on parse failure, as `MeetingThreadStore.load` does; add the
  missing corrupt-file test.

### F12 — Unloadable thread files vanish without a trace

- **Where:** `meeting-thread-store.ts:243-253` (`catch { return null }`, version/id mismatch →
  `null`); no logging in `main/meeting-threads/`; `features/threads/thread-calls.ts:22-25` sends
  the calls to "Not in a thread".
- **What fails:** a truncated file or a future `version: 2` hides the thread; its calls offer "Add to
  thread…" which overwrites `threadId` and detaches them permanently; a file with some malformed
  items is silently rewritten without them on the next edit.
- **Fix:** log the reason, keep the file as `thread.json.corrupt-<ts>`, add a `migrate(version)`
  step before the version check.

### F15 — Manual screenshot uses the unbound event log

- **Where:** `main/ipc/thread.ipc.ts:96-110` (resolve root for session A, await capture, then
  `appendAndBroadcast` → `options.eventLog.append`, which re-resolves `this.current` at call time,
  `session-manager.ts:637-648`); `bindCurrentSession` exists and Ask uses it.
- **Fix:** bind once at the top of `captureAndAppend`.

### F10 — No `fsync` (hypothesis)

`atomic-file.ts:138-139` writes the temp file and renames with no `sync()`. On APFS the rename is
atomic but data durability after power loss is not guaranteed. Applies to `thread.json`,
`profile-default-threads.json`, `session.json`, evidence and `transcript.md`. Low cost to fix
(open, write, `sync`, close, rename); decide whether the write frequency (autosave every 600 ms)
makes the cost acceptable (Q5).

## Recommended order of work

1. **Decide Q1** (ship §10 + §13 or change the copy). Everything else is smaller than this.
2. F4 (default thread on auto-selection) — small, clear bug, add the missing test.
3. F6 + F7 + F9 together: "errors become results, never silent" for threads and sessions.
4. F5 (`starting` flag), F15 (bind the event log), F16 (session-id guard on `session:get-events`).
5. F8 (edit/delete items) if the owner wants it in this release; otherwise document the limit.
6. F12 (quarantine + migrate step) before any `FILE_VERSION` bump.
7. F20 docs: ADR-0050 status line still says "not on `main` until that branch merges" though the
   branch is merged into this one; spec §3 vs History's "Move…" needs a banner note.

## Open questions for the owner

1. Does this release ship with Ask still reading `history.md` and no thread memory? The spec says
   §10 gates the release; `docs/progress.md` lists it under "Not done".
2. Should the preparation be visible in the live panel and sent to Ask, or is History-only
   acceptable with corrected copy?
3. Should memory items be editable/deletable, releasing the cited call?
4. Quarantine unreadable thread files and tell the person, or keep silent skipping?
5. Accept the `fsync` cost in `writeAtomicRevisioned` (shared by profiles, sessions, threads)?
6. Is `session:start` ever called from more than one window? If not, F5 may be judged closed by the
   renderer guard.

## Not verified (needs a live run)

- The full flow in the running app (create thread → add old call → Continue → Start → preparation
  on the new call and gone from the thread). `docs/progress.md` already lists this.
- Thread detail two-column layout at the 1100×720 minimum.
- Whether a corrupt `session.json` or `thread.json` ever occurs in practice (F9/F10/F12 are about
  handling, not frequency).

Raw findings with every low-severity item and the "Verified OK" list: `raw/threads.md`.

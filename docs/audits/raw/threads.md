# Audit: threads (meeting threads and the in-session thread)

Branch `feat/home-v2-design`, read-only audit, 2026-10-17. Nothing was run; every claim below comes from reading the code. "CONFIRMED" means I read the lines and can explain the failure; "HYPOTHESIS" means the mechanism is in the code but the outcome depends on timing or on the OS.

## 1. How it works today

1. `apps/desktop/src/shared/types/meeting-threads.ts` holds the wire types, the IPC input guards (`isThreadEdit`, `isCreateMeetingThreadInput`, `isMeetingThreadId`), the pure edit rules (`applyThreadEdit`) and the lossy reader (`sanitizeMeetingThread`). Main and the renderer test fake both use it.
2. `apps/desktop/src/main/meeting-threads/meeting-thread-store.ts` (`MeetingThreadStore`) owns all thread I/O on one promise queue (`enqueue`, line 209). Each op is read, modify, write with the revision it just read.
3. Disk, threads: `<userData>/meeting-threads/<t-uuid>/thread.json` = `{version:1, thread}` (`save`, line 257). Profile shortcuts: `<userData>/meeting-threads/profile-default-threads.json` = `{version:1, defaults:{slug:threadId}}` (`setProfileDefault`, line 188).
4. Write path: `writeAtomicRevisioned` (`packages/overlay-core/src/atomic-file.ts:115`): read file, compare content-hash revision, write `<file>.tmp-<hex>`, `rename`. No `fsync`.
5. Read path: `load` (line 237) = `readRevisioned`, `JSON.parse`, `version === 1`, `sanitizeMeetingThread`, `thread.id === folder name`; anything else returns `null`, which callers treat as "thread does not exist". `list` (line 215) scans every folder.
6. Membership is NOT in the thread. It is `threadId` on `<userData>/sessions/<sessionId>/session.json`, written by `setSessionThread` (`packages/overlay-core/src/session-store.ts:345`) through `updateSessionMetadata` (3 revision retries). `assignSession` (store line 114) refuses the running call and a call that the current thread's memory cites.
7. IPC: `apps/desktop/src/main/ipc/meeting-threads.ipc.ts` validates input, calls the store, and broadcasts `meeting-threads:changed` after each successful change. Renderer hook `use-meeting-threads.ts` re-reads `list` plus `getProfileDefaults` on every broadcast.
8. Launch: `apps/desktop/src/main/ipc/session.ipc.ts:135-160`. `session:start` with `{threadId}` reads the thread's `preparation`, `SessionManager.startSession` writes it into the first `session.json` (`preparation` field), then `clearPreparation(threadId, moved)` clears the thread's draft only if unchanged. Wired in `main/index.ts:454-459, 885-887`.
9. Renderer: `features/threads/*` (detail, assign dialog, launch field, default-thread field, recent threads), `features/home/home-page.tsx` (Thread field, profile shortcut), `features/history/history-page.tsx` (History by thread). Preparation autosaves 600 ms after typing stops (`thread-detail.tsx:414-432`).
10. In-session thread (a different thing): `events.jsonl` append-only per session (`packages/overlay-core/src/event-log.ts`, via `SessionManager.eventLog`, `session-manager.ts:637`), screenshots as `<session>/screenshots/*.png` (`main/thread/screenshot-store.ts`), Ask evidence as `<session>/evidence/<askId>.json` (`main/ai/evidence-store.ts`). `thread.ipc.ts` captures, saves the PNG, appends a `screen` event and broadcasts. `transcript.md` is derived at close.

## 2. Findings

### F1 — Ask and the digest still read and write the per-profile `history.md`, so threads isolate nothing

- **Severity:** high (the spec itself calls this a release blocker)
- **Status:** CONFIRMED
- **Where:**
  - `apps/desktop/src/main/ai/ask-session.ts:289` `? readHistory(deps.profilesRoot, request.profileSlug)` and `:308` `? [{ title: "History", content: history.content }]`
  - `packages/overlay-core/src/digest.ts:289` `await appendDigestToHistory(`, called with `metadata.profileSlug`
  - `docs/specs/2026-10-16-profiles-threads-and-session-launch.md:156` ("§10 must ship before the new model is released") and `:168` (read and write must change together)
- **Failure scenario:** Two calls with the Sales profile, one in thread "Acme renewal", one in thread "Beacon pilot". Both digests append to `profiles/sales/history.md` (last 20 entries). During the Beacon call, Ask puts Acme's summaries in its prompt, so an answer can quote Acme's terms to the Beacon client. A call in no thread reads and writes the same file. Spec §7 acceptance 2 ("two calls using Sales but different threads never share conversation memory") fails.
- **Suggested fix:** Ship spec §10 as one change: stop reading `history.md` in `ask-session.ts`, stop appending in `digest.ts`, store the summary with the session. Until then, keep any "threads isolate memory" claim out of the UI and docs.

### F2 — Ask does not read thread memory (spec §13 not started)

- **Severity:** high (the feature's stated purpose is not delivered)
- **Status:** CONFIRMED
- **Where:** `grep` for `threadId`, `MeetingThread`, `decisions`, `commitments` in `apps/desktop/src/main/ai/*`, `main/ipc/ask.ipc.ts`, `main/ipc/context-preparation.ts` finds nothing thread-related. The stable-prefix inputs are only `instructions` and `notes` built from profile notes plus `history.md` (`ask-session.ts:298-309`). `docs/progress.md` ("Not done") and ADR-0050 "Consequences" both say so.
- **Failure scenario:** A person records "Send the proposal" and a decision in a thread, starts a continued call, and asks "what did we agree?". Ask answers with no knowledge of either, while History shows them as the thread's reviewed memory. The memory is write-only today.
- **Suggested fix:** Implement §13 stable-part items 3-4 in the same change as F1; until then make sure release copy does not imply Ask uses thread memory.

### F3 — The preparation moves into `session.json` where only History reads it; nothing live sees it

- **Severity:** high (the UI promises an effect that does not exist)
- **Status:** CONFIRMED
- **Where:**
  - UI promise: `packages/i18n/messages/en.json:1136-1137` ("Moves into the next call in this thread at Start." / "Moves into this call at Start, and leaves the thread.")
  - The only readers of the session's `preparation` are `features/history/history-page.tsx:604-607` and the Home preview of the thread's draft (`thread-launch-field.tsx:95-99`). A search for `.preparation` over `apps/desktop/src/main` and `packages/overlay-core/src` finds no reader.
  - Spec `docs/specs/2026-10-16-profiles-threads-and-session-launch.md:108` says it transfers "into that session's notes", and §13 variable part 1 says Ask sends it.
- **Failure scenario:** The person writes "Ask about the budget" and presses Start. The draft disappears from the thread (`session.ipc.ts:154`) and is not shown in the live panel, the checklist or Ask. It is recoverable only by opening History after the call. "Moves into this call" reads as "I will have it in front of me".
- **Suggested fix:** Either show it in the live panel and feed it to Ask as the variable-part objective, or change the copy to say it is saved on the call record and visible in History after the call.

### F4 — A profile's default thread is never preselected for the profile Home selects on its own

- **Severity:** high (visible bug in the normal flow: the call silently lands in "Not in a thread")
- **Status:** CONFIRMED
- **Where:**
  - `apps/desktop/src/renderer/src/features/home/home-page.tsx:123` `useState<ThreadChoice>(NO_THREAD)` and `:399-404`, the only place a shortcut is applied: `if (!threadExplicit) { const shortcut = ... profileDefaults[next]; setThreadChoice(...) }` inside `selectProfile`.
  - `apps/desktop/src/renderer/src/features/home/use-session-draft.ts:80-83` picks `profiles[0]` with `setProfileSlugState` directly, bypassing `selectProfile`.
  - The test that "proves" the shortcut (`features/threads/home-threads.test.tsx`, "a profile's default thread is preselected...") first clicks Engineering, then Sales, so it exercises only the click path.
- **Failure scenario:** Sales has default thread "Acme renewal". The person opens Home; Sales is auto-selected (first profile); Thread shows "Not in a thread". They press Start and the call is recorded outside the thread. The same happens when `profileDefaults` loads after the profile was selected, or after the setup hand-off picks a profile (the hand-off effect only calls `setProfileSlug`). Spec §2: "Start from profile: its optional default thread".
- **Suggested fix:** Derive the shortcut in an effect keyed on `(selection, profileDefaults, threadExplicit)` instead of only inside the click handler; add a test that renders Home with a default for the auto-selected profile.

### F5 — `session:start` can create two sessions when invoked twice before the first finishes

- **Severity:** medium
- **Status:** CONFIRMED (mechanism); HYPOTHESIS that a real user triggers it (needs two overlapping invokes, e.g. a double press of the start chord, or two windows)
- **Where:** `apps/desktop/src/main/session/session-manager.ts:447` `if (this.current) {`, then `:452` `const handle = await createSession(...)`, then `:462` `this.current = handle.metadata;`. The thread path adds more awaits before this (`session.ipc.ts:141` `await options.threads.readPreparation`, which also waits in the store queue). The renderer guard is React state (`starting` / `ready` in `home-page.tsx`), which is stale within one render.
- **Failure scenario:** Two `session:start` calls both pass the `this.current` check. Two `sessions/<id>/session.json` are created, the second overwrites `this.current`, the first stays open forever (`endedAt: null`, never closed, no digest), and `onStarted` runs twice (`session.ipc.ts:161`) so the transcription engine is started twice. With a thread, both copy the same preparation and the second `clearPreparation` returns `false`.
- **Suggested fix:** Set a `starting` flag (or store a pending promise) synchronously at the top of `startSession` and reject a second call while it is set.

### F6 — I/O errors in the thread store throw through IPC instead of returning a `MeetingThreadResult`; the preparation badge sticks on "Saving..."

- **Severity:** medium
- **Status:** CONFIRMED
- **Where:**
  - `apps/desktop/src/main/ipc/meeting-threads.ipc.ts:27-32` documents "A refused change answers a MeetingThreadResult error rather than throwing", but `:72` `return announce(await store.edit(threadId, edit));` has no try/catch; `store.save` (store line 257) lets `writeAtomicRevisioned` throw (`ENOSPC`, `EACCES`, `RevisionMismatchError`). Same for `assignSession` (store line 128: `readSessionMetadata` does an unguarded `JSON.parse`, `session-store.ts:198`).
  - Renderer: `thread-detail.tsx:417-422` `const result = await window.api.meetingThreads.edit(...); dirty.current = false; setState(result.ok ? "saved" : "error");`. A rejected promise skips both lines, so `state` stays `"saving"`. `edit` at `:63-68` and `assign-dialog.tsx:70` also have no catch (the dialog's `finally` resets `busy` but shows no error).
- **Failure scenario:** Disk full or a permissions error while typing a preparation: the badge shows "Saving..." indefinitely, never "Not saved", and the Retry link (shown only for `state === "error"`, line 452) never appears. The person closes the app believing the text is saved.
- **Suggested fix:** Wrap the IPC handlers in a try/catch that returns `{ok:false, error:{kind:"io", message}}` (add an `io` kind), and add a try/catch in `PreparationEditor.save`.

### F7 — A preparation longer than 10,000 characters is rejected forever with a generic error

- **Severity:** medium
- **Status:** CONFIRMED
- **Where:** `shared/types/meeting-threads.ts:142-143` `return typeof edit.text === "string" && edit.text.length <= THREAD_PREPARATION_MAX_LENGTH;` (the guard rejects), versus `:225` which would truncate (`edit.text.slice(0, THREAD_PREPARATION_MAX_LENGTH)`). `thread-detail.tsx:458-465` `<textarea>` has no `maxLength`. IPC answer: `meeting-threads.ipc.ts:55-57` "meeting-threads:edit expects a thread id and a known edit."
- **Failure scenario:** Someone pastes notes of 12,000 characters. Every autosave fails; the badge shows "Not saved" with a Retry that fails identically, and `result.error.message` is never displayed by the editor. Leaving the thread flushes the same text and loses it silently (`thread-detail.tsx:404-408`, result ignored).
- **Suggested fix:** Add `maxLength={THREAD_PREPARATION_MAX_LENGTH}` to the textarea, show `result.error.message` on failure, and make guard and rule agree (reject or truncate, not both).

### F8 — Memory items cannot be edited or deleted, and an item that cites a call pins that call to the thread for good

- **Severity:** medium
- **Status:** CONFIRMED
- **Where:** `shared/types/meeting-threads.ts:73-81` (`ThreadEdit` has no edit-text or delete-item; `dismiss-proposal` only works on proposals), `:282-286` `threadCitesSession` (counts every kind and status, including resolved commitments), `meeting-thread-store.ts:135-145` (the refusal).
- **Failure scenario:** The person adds a decision "Pilot extended" with the wrong source call, or with a typo. It cannot be corrected or removed, and that call can never be moved or taken out of the thread ("... come from this call, so it stays there."). A resolved commitment pins its call just the same. Pressing Enter twice in `ItemAdder` (`thread-detail.tsx:330-339`, `setText("")` runs only after the await) adds a duplicate that is equally permanent. The only recovery is hand-editing `thread.json`.
- **Suggested fix:** Add `edit-item` / `delete-item` edits (same queue, same guards); deleting an item then releases its source call.

### F9 — One unreadable `session.json` breaks the whole call list, the launch-time digest resume, and every thread's call view

- **Severity:** medium
- **Status:** CONFIRMED (logic); HYPOTHESIS that corruption occurs (see F10)
- **Where:** `packages/overlay-core/src/session-store.ts:198` `return JSON.parse(revisioned.content) as SessionMetadata;` (no try/catch), used by `listSessions` at `:331`. Callers: `apps/desktop/src/main/ipc/session.ipc.ts:183` (History list), `session-manager.ts:525, 577, 610`, and `apps/desktop/src/main/index.ts:438` `void sessionManager.resumePendingDigests();` (an unhandled rejection at startup). The doc comment says "A directory with no readable `session.json` is skipped, not thrown on", which holds only for a missing file. `assignSession` has the same exposure (store line 128).
- **Failure scenario:** One `session.json` is empty or truncated (see F10) or hand-edited. `session:list-history` rejects; `useSessionHistory.refresh` (`use-session-history.ts:15-21`) has no catch, so `sessions` stays `[]`. Home's recent-thread call counts become 0, every thread shows "No calls", "Not in a thread" is empty, and no digest is resumed after launch. Thread files still load (they tolerate corruption), so the two stores behave inconsistently.
- **Suggested fix:** Make `readSessionMetadata` return `null` (and log) on a parse failure, as `MeetingThreadStore.load` does; add a corrupt-`session.json` test in `session-store.test.ts` (none exists).

### F10 — Atomic writes are not durable: the temp file is never `fsync`ed, so a crash or power loss can leave a zero-length target

- **Severity:** medium
- **Status:** HYPOTHESIS (depends on OS and filesystem behaviour after a crash; not reproduced)
- **Where:** `packages/overlay-core/src/atomic-file.ts:138-139` `await writeFile(tmpPath, content, "utf8"); await rename(tmpPath, filePath);` (no `sync()` on the file, none on the directory). Applies to `thread.json`, `profile-default-threads.json`, `session.json`. `evidence-store.ts:54-55` and `session-store.ts:266-268` (`transcript.md`) share the pattern.
- **Failure scenario:** The rename reaches the journal before the data blocks. After a power loss the file exists with zero bytes. `thread.json` then loads as `null` (F12: the thread disappears); `session.json` throws (F9); `profile-default-threads.json` silently resets to `{}` (`loadDefaults` returns empty defaults with the file's revision, store lines 273-284), so the next `setProfileDefault` overwrites every other shortcut. A failed `writeFile` also leaves an orphan `*.tmp-*` file that nothing cleans.
- **Suggested fix:** Open the temp file, write, `sync()`, close, then `rename`; best-effort removal of the temp file on error.

### F11 — The revision check is check-then-rename, and `session.json` has several uncoordinated writers

- **Severity:** low
- **Status:** HYPOTHESIS (the window is a few milliseconds; the file's own header calls it "accepted by design")
- **Where:** `atomic-file.ts:122-139` (read and compare, then write temp and rename; two writers can both pass the compare). Writers of the same `session.json` that do not share the store's queue: `setSessionThread` (via `MeetingThreadStore`), `closeSession` (`session-store.ts:293`), digest status updates (`session-manager.ts:537` and `digest.ts`), `resetSessionDigestForRetry`. `assignSession`'s check `deps.currentSessionId() === sessionId` (store line 119) is also not atomic with `SessionManager.closeSession` setting `this.current = null` before the durable close (`session-manager.ts:477-478`).
- **Failure scenario:** The person moves a call to a thread in the same instant a digest for that call flips `pending` to `complete`. Both read revision R, both pass the compare, the later rename wins, and either `threadId` or the digest status is lost. The retry loop (`session-store.ts:245`) only fires on a detected mismatch.
- **Suggested fix:** Serialise all `session.json` writes per session in main (one keyed queue), or re-verify the revision after the rename and retry.

### F12 — A thread file that fails to load vanishes without a trace; its calls silently turn into "Not in a thread"

- **Severity:** medium
- **Status:** CONFIRMED (the handling); HYPOTHESIS (what produces such a file: F10, a newer app version, hand edits)
- **Where:** `meeting-thread-store.ts:243-253` (`catch { return null; }`, `file?.version !== FILE_VERSION` returns `null`, id mismatch returns `null`); `shared/types/meeting-threads.ts:309-318` (`sanitizeMeetingThread` drops any item with a bad id or empty text); `features/threads/thread-calls.ts:22-25` (a session naming an unknown thread goes to `ungrouped`). There is no logging anywhere in `main/meeting-threads/`.
- **Failure scenario:**
  - (a) `thread.json` is truncated, or `version: 2` after a downgrade: the thread with its commitments and decisions disappears from Home and History with no message.
  - (b) Its calls show as "Not in a thread" and offer "Add to thread...", which overwrites their `threadId` (`session-store.ts:350-353`) and detaches them from the thread permanently, even if the file is repaired later.
  - (c) `assignSession` skips the has-memory check for a thread it cannot load (store lines 136-137), so a call cited by the unreadable thread can be moved out.
  - (d) A file with some malformed items loads, and the next edit saves the sanitised copy, silently deleting those items.
  - There is also no migration path: bumping `FILE_VERSION` would hide every existing thread unless `load` gains a migration step.
- **Suggested fix:** Log the reason per skipped file, keep the original as `thread.json.corrupt-<ts>` instead of ignoring it, and add an explicit `migrate(version)` step in `load` before the version check.

### F13 — Main never checks that an item's `sourceSessionId` exists or belongs to the thread; the has-memory guard covers only the call's current thread

- **Severity:** low
- **Status:** CONFIRMED
- **Where:** `meeting-threads.ipc.ts:65-71` (only the id shape is checked), `shared/types/meeting-threads.ts:229` (`sourceSessionId: edit.sourceSessionId` stored as given), `meeting-thread-store.ts:135-146` (reads only `currentThreadId`'s thread). The renderer offers only the thread's own calls (`thread-detail.tsx:361-365`), so this needs a forged or stale request.
- **Failure scenario:** Thread A holds an item citing call S that is in thread B (or in none). Moving S out of B, or into a third thread, is not refused, so A's source link silently stops rendering (`thread-detail.tsx:71-83` returns `null` when the call is not in `calls`). A session folder removed by hand has the same effect and no error.
- **Suggested fix:** In `edit` for `add-item`, require that the source session exists and has `threadId === thread.id`; in `assignSession`, check citations across all threads, not only the current one.

### F14 — Preparation autosave: `dirty` is cleared when a save finishes even if newer text was typed during it

- **Severity:** low
- **Status:** HYPOTHESIS (needs typing during the few milliseconds of an in-flight save)
- **Where:** `thread-detail.tsx:421` (`dirty.current = false;` after the await, unconditionally), `:396-398` (`if (!dirty.current) setDraft(thread.preparation);` runs on the `changed` broadcast). `onChange` at `:425-432` sets `dirty.current = true` and `pending.current = text`.
- **Failure scenario:** Text "a" is saved; the person types "b" while the save is in flight; the save returns and clears `dirty`; the `changed` broadcast brings `thread.preparation === "a"`, the effect resets the textarea to "a", and any character typed right after goes onto the old text. The pending save of "ab" still fires, so the loss is of keystrokes typed between the reset and the next change, not of the saved text.
- **Suggested fix:** Clear `dirty` only if `pending.current === null` when the save resolves.

### F15 — The live-thread screenshot path appends to "whatever session is current" after an await, so it can land in the next session

- **Severity:** medium (rare timing, but it writes an unreadable reference into the wrong session's log)
- **Status:** CONFIRMED (logic); HYPOTHESIS that the timing occurs (close then start inside one `desktopCapturer` call)
- **Where:** `main/ipc/thread.ipc.ts:96` resolves `screenshotsRoot` for session A, `:99` `await captureScreenshotLogged()`, `:103` saves the PNG under A, `:110` `await appendAndBroadcast(event)` which uses the unbound `sessionManager.eventLog` (`session-manager.ts:637-648`, resolves `this.current` at append time). `bindCurrentSession` (`session-manager.ts:661`, ADR-0033 D5) exists for exactly this and Ask uses it; `thread.ipc.ts` does not.
- **Failure scenario:** A manual screenshot is in flight; the call is closed and a new one started. The PNG is saved in A's folder and a `screen` event with `imageRef: "screenshots/..."` is appended to B's `events.jsonl`. In B's History the image never loads (the read looks under B's folder). If no session is active at append time, the append throws after the PNG was already written (orphan file).
- **Suggested fix:** Bind once at the top (`const bound = sessionManager.bindCurrentSession()`) and use its `eventLog` and `getSessionDir`, as Ask does.

### F16 — `session:get-events` accepts any non-empty string as a session id

- **Severity:** low
- **Status:** CONFIRMED
- **Where:** `session.ipc.ts:189-193` `if (typeof rawSessionId !== "string" || rawSessionId.length === 0) throw ...; return readSessionEvents(sessionsRoot, rawSessionId);`, which joins into `join(sessionsRoot, sessionId, "events.jsonl")` (`session-store.ts:92-102`). The meeting-threads IPC uses `isChecklistSessionId` for the same kind of value.
- **Failure scenario:** A renderer sends `"../../something"` and main reads and parses `<something>/events.jsonl`. Reach is limited to files with that exact name, but the renderer is untrusted by design and this is the one session-id channel that skips the guard. (`session:generate-digest` is safe: it resolves the id through `listSessions`, `session-manager.ts:577-579`.)
- **Suggested fix:** Reuse `isChecklistSessionId` in `session:get-events`.

### F17 — Profile deletion and the loose slug check leave dangling shortcuts and defaults

- **Severity:** low
- **Status:** CONFIRMED
- **Where:** `main/ipc/profiles.ipc.ts:250-260` (`profiles:delete` never touches `meeting-threads/`); `meeting-threads.ipc.ts:23-25` (`isProfileSlug` = `isChecklistSessionId`, which allows uppercase, dots and underscores, up to 200 chars, while real slugs match `^[a-z0-9]+(?:-[a-z0-9]+)*$`, `profile.ts:44`); `meeting-thread-store.ts:188-207` never checks the profile exists.
- **Failure scenario:** Delete profile "sales": `profile-default-threads.json` keeps `sales -> t-acme`, and threads keep `defaultProfileSlug: "sales"`. Recreating a profile named Sales inherits the old shortcut. Home falls back to the quick call for a missing profile (`home-page.tsx:206-212`) and the thread detail shows the raw slug (`thread-detail.tsx:85-89`), so the effect is cosmetic, but a shortcut with an invalid slug can be stored.
- **Suggested fix:** Use `isValidProfileSlug` in the IPC and drop shortcuts for a deleted profile in `profiles:delete`.

### F18 — Growth and scan cost: unbounded thread count, full rescans on every change, unbounded screenshots and evidence

- **Severity:** low
- **Status:** CONFIRMED (no caps); the impact depends on volume
- **Where:**
  - `meeting-thread-store.ts:215-231` reads every `thread.json` serially; `getProfileDefaults` (`:178-186`) does a full `listUnqueued` too, so each `refresh()` in `use-meeting-threads.ts:22-33` costs two scans, per mounted hook instance (Home, History, each `DefaultThreadField`), per broadcast. Every preparation autosave (600 ms after typing stops) emits a broadcast, and History additionally re-reads every `session.json` on it (`history-page.tsx:151`). Lists are capped at 500 items per kind (`THREAD_MAX_ITEMS`) but there is no cap on threads.
  - `thread.ipc.ts:99-111, 118-122` and `screenshot-store.ts:58-59`: each manual or Ask screenshot is a full-screen PNG with no limit or cleanup; an Ask capture whose request fails leaves an unreferenced PNG.
  - `evidence-store.ts:43-56`: a full system prompt and user text snapshot per Ask, including profile notes and `history.md`.
- **Failure scenario:** With hundreds of threads and thousands of sessions, typing in a preparation box causes repeated directory scans; disk use per long session grows with each screenshot and Ask without pruning.
- **Suggested fix:** Cache the list in main and invalidate on write; debounce the broadcast; refresh sessions only after `assignSession`. Decide a retention rule for screenshots and evidence before shipping.

### F19 — A failed or interrupted preparation clear leaves the draft in two places and the next call receives it again, with no signal

- **Severity:** low
- **Status:** CONFIRMED (a documented trade-off, ADR-0050 decision 5)
- **Where:** `session.ipc.ts:152-160` (`catch { // Kept in the thread ... }`), and a crash between `createSession` and `clearPreparation` (no journal).
- **Failure scenario:** The draft copied into call 1 stays in the thread; the person starts call 2 in the same thread and the old text moves into call 2 as well, while the thread's preview still shows it ("Moves into this call at Start"), so it looks intentional.
- **Suggested fix:** Accept it, or skip a draft whose text equals the previous call's `preparation` in that thread.

### F20 — Documentation and small ordering drift

- **Severity:** low
- **Status:** CONFIRMED
- **Where:**
  - `docs/adr/0050-meeting-thread-storage-and-membership.md:3` says "in force on `feat/meeting-threads` (not on `main` until that branch merges)"; that branch is already merged into this one (`f90d24d`).
  - `docs/specs/2026-10-16-profiles-threads-and-session-launch.md:85` ("Release UI does not offer casual reassignment of a session already in a thread") versus `features/history/history-page.tsx:599` ("Move...") and ADR-0050 decision 7, which allows it with the has-memory guard. The spec body was never reconciled.
  - `features/threads/thread-calls.ts:33-35` `lastActivity` ignores `thread.updatedAt`, while `MeetingThreadStore.list` sorts by `updatedAt` (store line 229), so Home's "Recent threads" order ignores memory edits and the store's order is overwritten anyway.
  - `shared/types/meeting-threads.ts:266` accepted proposals get `createdAt: now`, losing when the proposal was made.
- **Suggested fix:** Update the ADR status line and add a spec banner note; pick one ordering rule.

## 3. Verified OK (do not re-check)

- Thread and item ids cannot climb out: `isMeetingThreadId` is `^[A-Za-z0-9][A-Za-z0-9_-]*$`, max 100 (`shared/types/meeting-threads.ts:113-120`); the IPC applies it to thread ids and item ids (`meeting-threads.ipc.ts:55, 79, 93`) and `isChecklistSessionId` to session ids (`:79`); `load` also checks it (`meeting-thread-store.ts:240`). The IPC test covers `../escape` and `../../etc`.
- A thread file copied into another folder cannot speak for another id (`meeting-thread-store.ts:253`), covered by the "t-copy" test.
- Corrupt thread files are never overwritten: `edit` returns not-found (`:100`), `setProfileDefault` refuses (`:193`), `create` uses a fresh `t-<uuid>` (`:90`), so a bad file stays on disk untouched.
- Edits are serialised: `enqueue` (`:209-213`) chains on success and failure, and the "serialises quick edits" test checks four parallel adds. A rejected task cannot deadlock the queue (`this.queue = next.catch(() => undefined)`).
- `clearPreparation` compares the exact text and clears only on equality (`:164-175`), so text typed after Start began is kept (store test "clears it only if unchanged"). `readPreparation` does not clear (`:160-162`). The IPC reads, starts the session, then clears (`session.ipc.ts:141-154`), and a clear failure is swallowed (`:157`), so a failed Start loses nothing.
- The running call cannot be moved (`meeting-thread-store.ts:119-127`; store test "refuses to move the running call"). Membership is one field on `session.json` (`session-store.ts:78`, `setSessionThread` `:350-353`), so a call cannot be in two threads.
- Legacy sessions without `threadId` read as "Not in a thread" with no rewrite (`session-store.ts:163`, `thread-calls.ts:22`); `createSession` does not write `threadId: null`.
- `setSessionThread` goes through `updateSessionMetadata`, which retries a revision mismatch up to 3 times with a fresh read (`session-store.ts:226-253`), so a concurrent close or digest write does not make assign fail in the common interleaving.
- Item caps are enforced when adding (`THREAD_MAX_ITEMS`, `applyThreadEdit` lines 231, 235, 238, 257); sanitising caps text and preparation lengths (`:320, 328-331`); `isThreadEdit` guards every variant by shape.
- `getProfileDefaults` drops shortcuts to missing threads (`:178-186`), and `setProfileDefault` refuses a missing thread (`:193`).
- Item ids are `i-<uuid>`, thread ids `t-<uuid>` (`:90, :101`); no collision risk in practice. `accept-proposal` reuses the proposal id for the decision, which is safe because the proposal is removed in the same edit (`shared/types/meeting-threads.ts:259-263`).
- `assignSession` to the same thread is a no-op returning the metadata (`:131`); a missing session or thread gives `not-found` (`:129, 132-134`).
- Dates: nothing in the thread code groups by calendar day; ordering uses epoch milliseconds (`startedAt`, `updatedAt`), and the UTC stamp in `generateSessionId` is only an id. No timezone bug found.
- `events.jsonl`: one `appendFile` per event, a torn trailing line is dropped on read and a malformed middle line throws (`event-log.ts` `parseEventLog`), consistent with the crash model it documents. Screenshot reads are confined to a flat `screenshots/<file>` with `..` and `/` rejected (`screenshot-store.ts:86-91`). `evidence-store` validates `askId` on write and read (`:36, :47, :63`).
- IPC contract vs implementation: `electron-api.ts:433-448` and `preload/index.ts:354-370` match the six channels plus `onChanged`; result shapes match what main returns (`SessionSummary` is `SessionMetadata`). `SessionLaunch` is validated by `isSessionLaunch` (`shared/types/session.ts:98-102`) and the thread id again by `isMeetingThreadId` (`session.ipc.ts:138`).
- A thread chosen on Home that no longer exists makes `session:start` refuse before any session is created (`session.ipc.ts:142`, test "refuses a thread that does not exist").

## 4. Test coverage: what is proven and what is not

Proven (unit level, temp dirs): create/rename/edit rules, Resolve/Undo, proposal accept/dismiss, not-found errors, skipping a corrupt thread file and an id-mismatch folder, serialised parallel edits, legacy sessions, assign/move/remove, running-call refusal, has-memory refusal, preparation read and clear-if-unchanged, profile default set/clear/prune (`meeting-thread-store.test.ts`); IPC input rejection and broadcasts (`meeting-threads.ipc.test.ts`); the launch hand-over against a fake thread dependency (`session.ipc.test.ts:392-465`); Home and History flows against `fake-api.ts`.

Not proven:

- Anything with a failing disk (`ENOSPC`, rename failure) or a throwing `readSessionMetadata`; F6 and F9 are untested.
- A corrupt or empty `session.json` (no such test in `session-store.test.ts`).
- The real `MeetingThreadStore` together with the real `registerSessionIpc` and `SessionManager`: `session.ipc.test.ts` uses a fake `threads` object, and the `main/index.ts:885-887` wiring has no test.
- Concurrency between `assignSession` and `closeSession` or digest writes (F11), and two overlapping `session:start` calls (F5).
- Renderer behaviour is tested against `fake-api.ts`, a reimplementation of main; it shares `applyThreadEdit` but not the store's guards, has-memory or the IPC validation. No test for the autosave race (F14), the over-length preparation (F7), the initial profile default (F4), or the `PreparationEditor` flush on unmount.
- No test on whether Ask includes or excludes thread memory or `history.md` (nothing to test yet; F1, F2).

## 5. Open questions for the reviewer

1. F1/F2: is the release meant to ship with Ask still reading the profile's `history.md` and no thread memory, or are §10 and §13 gating? The spec says §10 gates the release (line 156); the progress entry lists it under "Not done".
2. F3: should the preparation be visible in the live panel and in Ask for this release, or is "History only" acceptable with changed copy?
3. F8: should memory items be deletable and editable, and should deleting one release its source call? ADR-0050 reopen condition 1 reads as if this was deferred on purpose.
4. F12: should an unreadable thread be quarantined (renamed) and surfaced to the person, or is silent skipping the intended behaviour?
5. F10: is the app willing to take the `fsync` cost in `writeAtomicRevisioned` (it is shared by profiles, sessions and threads)?
6. F5: is `session:start` ever expected to be called from more than one window? If not, the renderer's `starting` guard may be judged enough.
7. Spec §3 says the release UI does not offer reassigning a call that is already in a thread, but the build offers "Move..." with a source-thread guard only. Which one is authoritative?
8. Evidence snapshots store the whole system prompt (profile notes, history) on disk per Ask; does the Confidential profile policy allow that, and is there a retention rule? (Not verified; I did not read `confidential-policy.ts`.)

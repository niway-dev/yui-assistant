# Meeting threads — implementation plan

> **Blocked pending revision (2026-10-16):** ADR-0048 and [the revised product specification](../specs/2026-10-16-profiles-threads-and-session-launch.md) supersede this plan's minimal styles, profile migration mapping, launch contract and ambiguous checklist semantics. Preserve this working record, but do not execute it unchanged. The replacement implementation plan has not been written.

Working document. The PR that ships the last step deletes it; git keeps it.

Backlog: csdev19/invisible-assistant#144. Spec:
`docs/specs/2026-10-16-meeting-threads-design.md` (merged in #146, `main`
`9061185`). ADRs it executes: 0042 (thread owns memory, file-based),
0043 (styles separate from threads), 0044 (explicit, journaled migration),
0045 (notes stay with the session; memory changes only through review).
Open questions take the spec's defaults: one recurring meeting per thread,
suggestions never auto-apply, Assist sends the last 5 history entries,
"Ask about this thread" v1 reads `memory.md` + history only.

Visuals come from the Claude Design prototypes `Yui Meetings`,
`Yui Meetings 2` and `Yui Onboarding v2` (links in the 15 Oct brief). This
plan is about state, data and the order of PRs; it decides nothing the spec
already decided. Section references below (§n) point at the spec.

Merged dependency: #145 (three-stage wizard). Its O3 calls
`window.api.profiles.create` (`setup-wizard.tsx`, `finish()`); PR 4 switches
it to `meetings.create`.

## Ground rules for every PR

- `bun run verify` green and the app usable at every merge: dual read of
  profiles and meetings until PR 7 (ADR-0044 §Consequences).
- Every id crossing IPC is a slug, a session id or a validated filename;
  main resolves paths (`profiles.ipc.ts` is the model). Renderer never
  touches Node.
- Every write goes through `writeAtomicRevisioned` (`atomic-file.ts`).
  Unknown frontmatter lines round-trip (`frontmatter.ts`).
- Code, IPC and disk say `meeting`/`meetings`/`style`; UI strings say
  "thread" / "Meetings" (decision 2). `thread:*` stays the live event log.
- i18n: every new string in `packages/i18n/messages/en.json` and `es.json`.
- Each PR body says what was built, what is not proven live and what is not
  done, and lists the spec failures its tests cover. (`docs/progress.md` is
  archived as of 2026-10-19; do not add entries.)
- Tests first, named after the failure they prevent (spec "Failures this
  must protect against", quoted as F1–F10 below):
  - F1 style edit moves/deletes/merges thread history or memory
  - F2 two threads sharing a style share a fact, open item or note
  - F3 digest appended to the live thread instead of the digested session's
  - F4 `memory.md` written by anything but a reviewed suggestion or an
    explicit edit (never by a digest or a note)
  - F5 a carried item marked done in the new call edits the old session
  - F6 migration runs twice or half-way without being idempotent/resumable
  - F7 a session attached to a thread the owner did not confirm
  - F8 a quick call acquiring memory or feeding a thread's history
  - F9 the stable prefix depending on the clock or the conversation (N8)
  - F10 a hand-written frontmatter key lost on save

## PR sequence

### PR 1 — `feat(overlay-core): meeting, style and memory documents`

Pure package, no app wiring, no behaviour change for users. Spec §3.1–3.4.

Add in `packages/overlay-core/src/`:

- `meeting.ts`: mirrors `profile.ts` for `meetings/<slug>/` — constants
  (`MEETING_DOCUMENT_FILENAME = "meeting.md"`, `MEMORY_FILENAME`,
  `PREPARE_FILENAME`), `MeetingDocumentFields` (`name`, `style`,
  `confidential`, `model`, `context` body), `read/writeMeetingDocument`,
  `read/writeChecklist`, `read/writeHistory`, `listNotes/readNote/writeNote/
deleteNote`, `read/writePrepare`, `listMeetings`, `createMeeting`,
  `deleteMeeting`, `meetingExists`. Reuse `isValidProfileSlug`,
  `deriveProfileSlug`, `isValidNoteFilename` by re-export under meeting
  names; do not fork the regexes.
- `style.ts`: `styles/<slug>/style.md` — `StyleDocumentFields` (`name`,
  `model?`, `instructions`), `read/writeStyleDocument`, `listStyles`,
  `createStyle`, `deleteStyle`, `GENERAL_STYLE_SLUG = "general"`,
  `seedGeneralStyle(stylesRoot)` using `PROFILE_INSTRUCTIONS_SEED`
  (`base-instructions.ts`).
- `memory.ts`: `parseMemory(content)` → `{ open: MemoryItem[], decisions:
MemoryItem[], unknown: string[] }` reading the HTML-comment provenance
  tokens `since`, `session`, `owner`, `resolved`, `current`; `serializeMemory`;
  `applyMemoryBounds` (40 open, 40 decisions, newest 20 resolved kept);
  `resolveOpenItem`, `addDecision`, `addOpenItem` as pure functions. Never
  throws on a hand-edited file; unparseable lines are kept as text.
- `frontmatter.ts`: `style` becomes the fourth managed key. `profile.md`
  parsing is unchanged because the key is simply absent there.
- `digest.ts`: `parseHistoryEntries` accepts `## <ISO> · <sessionId>` and
  the old `## <ISO>`; `HistoryEntry` gains `sessionId?: string`;
  `serializeHistoryEntries` writes the new heading when present; new
  `deriveReviewSuggestions(summary, memory)` → `Suggestion[]` (`open-item`
  from `## Open items`, `decision` from `## Agreements`, `resolve` when an
  agreement's normalised text matches an open item). No prompt change yet.
- `carryover.ts`: `deriveCarryover({ memory, lastSessionChecklist })` →
  open items of `memory.md` plus unchecked `source: "session"` reminders of
  the last ended session, deduplicated by normalised text (§4,
  `meetings:get-carryover`).

Tests (write first): `meeting.test.ts`, `style.test.ts`, `memory.test.ts`,
`carryover.test.ts`, additions to `digest.test.ts` and `frontmatter.test.ts`.
Named cases:

- F10: a `meeting.md` with `owner: Ana` and a blank line round-trips byte
  for byte through read → write; same for `style.md`.
- F4 (parser side): `parseMemory` on a hand-edited file with a bullet
  missing its comment keeps the bullet as text and drops nothing.
- Bounds: 41 open items → 40 after `applyMemoryBounds`, the newest kept;
  21 resolved → 20, the oldest resolved dropped, no open item dropped.
- Heading compatibility: a `history.md` mixing old and new headings parses
  to the same entries; serialising preserves which had a session id.
- `deriveReviewSuggestions`: a digest whose `## Agreements` contains an
  existing open item yields one `resolve` and no duplicate `decision`;
  a digest with no sections yields `[]`.
- Unverified claim from the spec to settle here: one test writes
  `memory.md` with provenance comments, re-reads it through a
  CommonMark round trip (`marked` or the repo's markdown renderer, whichever
  exists) and asserts the comments survive. Record the result in the
  progress entry; if they do not, the ADR-0042 reopen condition is already
  met and PR 2 stores provenance in a sidecar JSON instead.

Progress entry: "Meeting threads, PR 1 — documents and parsers". No i18n.
Reviewers: nothing to click; read the test names against F1–F10.

### PR 2 — `feat(desktop): meeting and style stores, IPC contract, dual-read Ask and digest`

Main process and the contract. Spec §3.3, §4, §5, §6 (dual read), ADR-0042
decision 3, ADR-0019 extension. Renderer gains the API but no screen uses it
yet.

- `src/shared/types/`: new `meetings.ts` (`MeetingSummaryDto`,
  `MeetingSnapshot`, `CreateMeetingInput`, `OperationResult<T>` renamed from
  `ProfileOperationResult` with a type alias kept), `styles.ts`,
  `review.ts` (`Suggestion`, `ReviewVerdict`), `notes.ts`; `ipc.ts` gains
  every channel in §4 (`meetings:*`, `styles:*`, `notes:*`,
  `session:rename`) and `electron-api.ts` the matching `DesktopApi`
  groups; `session.ts` `SessionMetadata` gains `meetingSlug: string | null`,
  `styleSlug: string`, `title?: string`, `legacyProfileSlug?: string`;
  `checklist.ts` `ChecklistItemSource` gains `"carried"` with optional
  `from`, `fromAt` and `isChecklistItem` skips unknown sources instead of
  rejecting the file.
- `src/main/meetings/meeting-store.ts`, `style-store.ts`,
  `review-store.ts` (`sessions/<id>/review.json`),
  `src/main/notes/session-notes-store.ts` (`sessions/<id>/notes.md`,
  50,000-character cap, atomic); `src/main/ipc/meetings.ipc.ts`,
  `styles.ipc.ts`, `notes.ipc.ts`, each a `register*Ipc` composed in
  `src/main/index.ts` next to `registerProfilesIpc` (line ~445).
  `migrate-*` channels are registered in PR 3, not here.
- `session-store.ts` (`packages/overlay-core`): `createSession` writes
  `meetingSlug`, `styleSlug`; `readSessionMetadata` normalises an old record
  to `meetingSlug: null` + `legacyProfileSlug` unless the journal (PR 3)
  marks the profile `done`; until PR 3 lands the journal reader is a stub
  that always answers "not migrated".
- `session.ipc.ts` + `session-manager.ts`: `session:start` accepts
  `{ meetingSlug: string | null, carried: string[] }` **or** the old
  `profileSlug: string` for one release; `startSession` seeds carried rows
  (`source: "carried"`, `from`, `fromAt`) through `SessionChecklistStore`
  (`session-checklist-store.ts`), still seeding `profile`/`meeting`
  checklist rows as today.
- `ask-session.ts` (~L253–312): when the session has `meetingSlug`, read
  `meeting.md`, the style, `memory.md` (bounded), `context/*.md` and the
  last 5 history entries; when it has only `profileSlug`, today's path.
  `composeInstructions` (`core-instructions.ts`) gains `threadContext`.
  Quick call (`meetingSlug: null`): default style, no memory/history/context.
  `assembleStablePrefix` signature unchanged.
- `digest.ts` + `session-manager.ts`: `DigestProfileForProvider` →
  `DigestSubject { kind: "meeting" | "profile" | "none", slug?,
confidential, model? }`, read from the digested session's record
  (ADR-0019). Append to `meetings/<slug>/history.md` with the session id in
  the heading, or to the profile's `history.md` on the legacy path, or to
  `sessions/<id>/digest.md` for `none`. Then `deriveReviewSuggestions` →
  `review.json` as `pending`. `memory.md` is never written here.
- `bootstrap.ts`: `seedGeneralStyle` on startup, idempotent.
- `confidential-policy.ts` / `resolveReasoningAccess`: read `confidential`
  and `model` from the meeting when present (ADR-0043 decision 3).
- Measure the unverified claim: log the stable-prefix character count
  before and after on a thread with 20 digests (use a fixture) and put the
  numbers in the progress entry.

Tests first (`meetings.ipc.test.ts`, `styles.ipc.test.ts`,
`notes.ipc.test.ts`, `session.ipc.test.ts`, `session-manager.test.ts`,
`ask-session` tests, `digest.test.ts`, `session-store.test.ts`):

- F3: two sessions, A ended and B live; digesting A appends to A's
  thread's `history.md`, never B's (mirror of the existing N1 regression).
- F4: after a successful digest, `memory.md` bytes are unchanged and
  `review.json` has pending suggestions.
- F8: a session with `meetingSlug: null` produces no `history.md` append
  anywhere and its Ask prefix contains no "Memory" or "History" block.
- F9: the stable prefix for the same thread is byte-identical across two
  Asks a minute apart with a growing `notes.md`; notes appear only in the
  volatile suffix under `## My notes for this call`.
- F2: two threads sharing `general`; a context line written to thread A is
  absent from thread B's prefix.
- F7 (store side): `readSessionMetadata` on an old record with
  `profileSlug` returns `meetingSlug: null` while the journal is empty.
- Legacy: `session:start("acme", settings)` still starts and digests
  against the profile.
- `styles:delete` on a style named by a thread returns `in-use` with the
  thread slugs.
- `notes:set` beyond 50,000 characters is truncated, never rejected;
  `notes:changed` is broadcast.

i18n: none (no UI). Progress entry: "Meeting threads, PR 2 — stores,
contract, dual read" with the prefix-size numbers. Reviewers: start a call
on an existing profile, check the digest still lands in the profile's
`history.md`; inspect `review.json` appearing next to it.

### PR 3 — `feat(desktop): profile to thread migration, preview and journal`

Spec §7, ADR-0044. No navigation change yet except the entry point.

- `packages/overlay-core/src/meeting-migration.ts`: `previewProfile`
  (pure: profile document + sessions → `MigrationPreview`),
  `applyProfile` with the journal
  (`userData/migrations/profiles-to-meetings.json`, steps `style`,
  `meeting`, `files`, `sessions`, `done`), `retireQuickCall`.
  Reuse `profile-migration.ts`'s seed detection
  (`LEGACY_BASE_INSTRUCTIONS_V1`, `PROFILE_INSTRUCTIONS_SEED`) to decide
  "use `general`".
- `meetings:migrate-preview`, `meetings:migrate-apply`,
  `meetings:migrate-status` in `meetings.ipc.ts`; the journal reader
  replaces PR 2's stub in `readSessionMetadata`.
- Renderer: `features/meetings/migrate-dialog.tsx` (per-profile preview:
  style choice or rename, file list, open items from the newest digest,
  sessions checked by default and uncheckable; Apply; Undo is not offered,
  the journal is). Entry point "Organise your profiles" on Home and later
  Meetings while `profiles/` holds anything but `quick-call`
  (`useProfiles` already filters it). `profiles-page.tsx` becomes read-only
  (editor disabled, banner with the entry point).

Tests first (`meeting-migration.test.ts`, `meetings.ipc.test.ts`,
`migrate-dialog.test.tsx`):

- F6: kill the apply after step `files` (inject a throwing fs on
  `sessions`), run apply again → one thread, one style, every session
  rewritten once, journal ends in `done`; a third run is a no-op (no writes,
  assert via a spy on `writeAtomicRevisioned`).
- F7: a preview with one session unchecked → that session gets
  `meetingSlug: null` and `legacyProfileSlug`, and `history.md` is moved
  unchanged.
- F10: `profile.md` with an unknown key becomes `meeting.md` with the same
  key and `style:` added.
- Seed detection: a profile whose body is the seed gets `style: general`
  and no new style folder.
- Quick call retirement: `quick-call` sessions become `meetingSlug: null`
  and the folder is removed only after the journal's `sessions` step.
- Dialog: Apply is disabled until the preview loaded; the session list
  shows each with date and first line; unchecking persists into the apply
  payload.

i18n: `migrate.*` keys EN/ES. Progress entry: "Meeting threads, PR 3 —
migration" including a manual run on the owner's real `userData` copy
(copy the folder first; record counts before and after). Reviewers: run the
migration on a copy of real data, kill the app mid-apply once, relaunch,
finish.

### PR 4 — `feat(desktop): Meetings, thread overview, styles in Settings, wizard O3 creates a thread`

Spec §8 (S1 data, S2, S3, S7, Settings › Assistant styles, wizard O3).
Prototype: `Yui Meetings` (S2, S3, S7, Settings) and `Yui Onboarding v2` (S3
empty).

- `features/meetings/`: `meetings-page.tsx` (library: Threads / All calls,
  search, multi-select of ungrouped sessions → `meetings:assign-sessions`),
  `thread-overview.tsx` (`meetings:get`; "Where we left off" derived in the
  renderer from `memory.md` + newest history entry; Open items with Bring
  (renderer selection until Start) and Done (`meetings:resolve-review`-style
  write marking the item resolved with today's session as source);
  preparation notes → `meetings:set-prepare`; Decisions; Past meetings;
  pending review count from `meetings:list-review`; empty states for a new
  thread), `new-thread-dialog.tsx` (`meetings:create`), `use-meetings.ts`.
- `features/settings/`: "Assistant styles" section (`styles:*`, "Used by"
  from `meetings:list`, delete refused with the list).
- `base-app.tsx`: `BASE_PAGES` gains `"meetings"`; `"profiles"` stays until
  PR 7; sidebar order Home, Meetings, All calls (History), Settings.
- `home-page.tsx`: cards from `meetings:list` (name, `lastCallAt`,
  `lastLine`, `openItemCount`), Quick call, New thread; Start calls
  `session:start` with `{ meetingSlug, carried }` where `carried` is the
  overview's Bring selection (passed via `setup-handoff`-like one-shot
  state or route state; do not add a store if props suffice). Keep the
  readiness gate from #145 (`startBlockedKey`).
- `setup-wizard.tsx` `finish()`: `outcome === "profile"` becomes
  `"meeting"`: `window.api.meetings.create({ name, styleSlug, context })`
  with `styleSlug` from `styles:list` matched to the use-case template
  (create the style if the suggested one does not exist); `setup-handoff`
  carries `{ kind: "meeting", slug }`; Home selects it. Wizard tests
  updated: the end-to-end test from #145 ("a session then starts on the new
  profile") becomes "on the new thread".
- `history-page.tsx`: show `title` when present and the thread name instead
  of `profileSlug` (L175, L188); ungrouped sessions labelled.

Tests first (`meetings-page.test.tsx`, `thread-overview.test.tsx`,
`new-thread-dialog.test.tsx`, settings styles tests, `home-page.test.tsx`,
`setup-wizard.test.tsx`, `base-app` test):

- F1: editing a style's instructions in Settings issues `styles:update`
  only; no `meetings:*` write (spy on `window.api`).
- F5: Bring then Done on an overview item → one `meetings:resolve-review`
  write with the current session as source; the old session's
  `checklist:toggle` is never called.
- F7 (UI side): assigning sessions from the library issues
  `meetings:assign-sessions` with exactly the checked ids and shows "Calls
  added. Review available summaries to prepare thread memory."
- Overview empty state: a thread with no calls shows the empty copy and no
  invented items; Start is gated by #145's readiness reasons.
- Wizard O3: "Create thread" creates the style once and the thread once;
  Home starts a session with that `meetingSlug`.
- Settings: deleting a style in use shows the threads and does not delete.

i18n: `meetings.*`, `styles.*`, updated `onboarding.*` (thread wording),
`home.*` card strings, EN/ES. Progress entry: "Meeting threads, PR 4 —
Meetings and styles". Reviewers: create a thread from the wizard, start a
call, end it, see the digest land in `meetings/<slug>/history.md` and the
thread overview show "Where we left off".

### PR 5 — `feat(desktop): in-call notes and carried items in the live panel`

Spec §4 (`notes:*`, `session:start` carried), §5 volatile block, ADR-0045
decisions 1–3 and 7. Prototype: brief §5 S5.

- `session-window.ts`: `PANEL_TABS` gains `"notes"`; panel content
  protection unchanged (every panel surface is already protected; add a
  test that the new tab renders inside the same protected window, not a
  new `BrowserWindow`).
- `features/panel/notes-tab.tsx`: plain textarea, debounced ≈500 ms
  `notes:set`, flush on blur, tab change and `session:close`; "Saving…" /
  "Saved"; copy "Assist can use these notes in this call". Optional `[mm:ss]`
  insert shortcut.
- Preparation notes: on `session:start` with a `meetingSlug`, main moves
  `prepare.md` into `sessions/<id>/notes.md` under `## Before the call` and
  empties the draft (ADR-0045 decision 1).
- `ask-session.ts`: volatile suffix gains `## My notes for this call` with
  the last 4,000 characters of `notes.md`; digest input gains `## My notes`
  with the whole file and the instruction to treat them as the person's
  statements (`DIGEST_INSTRUCTIONS` amended; snapshot test updated).
- `features/checklist/`: carried rows show "from <date>" from `fromAt`;
  ticking a carried item writes the session checklist as today and queues a
  `resolve` suggestion (`review-store`) instead of touching `memory.md`.

Tests first (`notes-tab.test.tsx`, `notes.ipc.test.ts`, `session.ipc.test.ts`,
`ask-session` and `digest` tests, `checklist.ipc.test.ts`):

- F9: notes never appear in the stable prefix; two Asks with different
  notes share a byte-identical prefix.
- F4: ticking a carried item leaves `memory.md` unchanged and adds one
  pending `resolve` suggestion.
- F5: ticking a carried item never calls `checklist:toggle` for `from`'s
  session.
- F8: notes on a quick call are saved to the session and reach the Ask
  suffix; no thread file changes.
- Crash safety: a `notes:set` 400 ms after typing is flushed on
  `session:close` before the digest reads the file.
- Preparation move: after start, `prepare.md` is empty and `notes.md` starts
  with `## Before the call`.

i18n: `panel.notes*`, `checklist.carriedFrom`, EN/ES. Progress entry:
"Meeting threads, PR 5 — notes and carried items". Reviewers: type a note
mid-call, ask about it, end the call, find it in the session and in the
digest's input evidence.

### PR 6 — `feat(desktop): after-call review, session detail, rename`

Spec §6 review surface, §8 S4 and S6. Prototype: `Yui Meetings 2`.

- `features/meetings/review-sheet.tsx`: lists `review.json` for the ended
  session (`meetings:list-review`), accept / edit / dismiss per suggestion
  (`meetings:resolve-review`), "Review later" leaves pending, "Save
  updates" returns to the thread overview; failed or refused digest → no
  suggestions, notes and transcript readable. Shown once after a call ends
  for a thread session; never for a quick call.
- `features/history/session-detail.tsx`: title rename (`session:rename`),
  thread chip, summary with source links into the transcript
  (`session:get-events`), `notes:get` rendered as "Your notes" distinct from
  participant lines, "Summary unavailable · Retry"
  (`session:redigest-failed`), pending state, "Add to a thread" for an
  ungrouped session (`meetings:assign-sessions` with one id).
- Thread overview: pending count badge links to the review sheet.

Tests first (`review-sheet.test.tsx`, `session-detail.test.tsx`,
`meetings.ipc.test.ts`):

- F4: accept writes `memory.md` once through `meetings:resolve-review`;
  dismiss writes only `review.json`; a digest run during an open review
  does not write `memory.md`.
- Condition kept: editing a `decision` suggestion preserves its text's
  condition clause (the smoke-test example from the brief) in `memory.md`.
- Dismiss deletes nothing: transcript, `history.md` entry and `notes.md`
  unchanged (byte compare).
- Review later: suggestions stay `pending`; starting the next call is not
  blocked.
- Bounds on write: accepting the 41st open item drops the oldest resolved
  one, never an open one.
- Rename: `session:rename` rejects empty and over-long titles; History
  shows the title.

i18n: `review.*`, `session.*` detail strings, EN/ES. Progress entry:
"Meeting threads, PR 6 — review and session detail". Reviewers: end a call,
edit one suggestion, accept one, dismiss one, confirm `memory.md` by hand.

### PR 7 — `feat(desktop): retire the profile read path, Ask about this thread`

Spec §9 step 6, §8 S9. Only after the owner's journal says `done` for every
profile (check `meetings:migrate-status` on the owner's machine first and
record it in the PR body).

- Remove the profile branch from `ask-session.ts`, `session-manager.ts`
  digest subject, `session:start`'s legacy signature, `features/profiles/`
  and `BASE_PAGES` `"profiles"`; `QUICK_CALL_SLUG`/`QUICK_CALL_NAME` and
  `useProfiles`' hiding logic go; `registerProfilesIpc` removed, `profiles:*`
  channels deleted from `ipc.ts` and `electron-api.ts` (the renderer must
  compile with no reference left).
- `meetings:ask` (S9): an Ask whose stable material is the thread's
  `memory.md` + last 5 history entries and whose volatile part is the
  question; same `ask:*` terminal contract (ADR-0033). Unsupported answer
  copy from the brief when the material has nothing on the question (the
  model is told to say so; the UI shows "Browse its meetings").
- `features/meetings/ask-thread.tsx` with the three suggested questions and
  the scope line "Uses meetings in <thread> only".
- Docs: `apps/documentation/src/content/docs/desktop/settings-and-memory.mdx`
  ("the thread is chosen per session"), README mention, and delete this
  plan file.

Tests first: `ask-thread.test.tsx`, `ask.ipc.test.ts` additions,
`no-profile-reference.check.test.ts` (greps `src/` for `profileSlug` and
`profiles:` outside `legacyProfileSlug` and the migration), `ask-session`
tests for `meetings:ask` material (F2: the material contains only this
thread's files; F8: refused for `meetingSlug: null`).

i18n: `askThread.*` EN/ES; remove dead `profiles.*` keys. Progress entry:
"Meeting threads, PR 7 — profiles retired". Reviewers: ask the invite-only
question in two threads; one answers with a source, the other says it
cannot.

## Dependency graph and parallelism

```
PR 1 (package) ──► PR 2 (contract, stores, dual read) ──► PR 3 (migration)
                                   │                          │
                                   ├──► PR 4 (Meetings UI, styles, wizard O3)
                                   │          │
                                   ├──► PR 5 (notes, carried)   ◄── independent of PR 4 except Home's `carried`
                                   │          │
                                   └──► PR 6 (review, session detail) ◄── needs PR 4's overview for the badge
                                                                  │
                                              PR 7 (retire profiles, S9) ◄── needs PR 3 run on the owner's machine + PR 4–6
```

Parallelisable on separate subagents, each in its own worktree:

- After PR 2 merges: **PR 3**, **PR 4** and **PR 5** touch disjoint files
  (`meeting-migration.ts` + `migrate-dialog.tsx` / `features/meetings/` +
  `settings` + wizard / `features/panel` + `features/checklist` +
  `ask-session.ts` volatile block). The one shared line is
  `home-page.tsx`'s Start payload (`carried`): PR 4 owns it; PR 5 only reads
  carried rows in the panel.
- **PR 6** after PR 4 (it links from the overview) but it can start on a
  branch off PR 4's branch.
- **PR 1 → PR 2** are sequential; PR 2 is the critical path and should run
  on the stronger model.
- **PR 7** is last and serial.

## Risks

1. **Migration on real user data (PR 3).** The owner's `userData` holds the
   only copy of their history. Mitigation: the journal is written before
   each step, the apply test kills mid-way and resumes (F6), and the manual
   check runs on a copied `userData` first. Never run apply on the live
   folder in a test.
2. **Prompt size and caching (PR 2).** Decision 5 changes the prefix shape;
   ADR-0007 says caching is verified, not assumed. Measure the prefix on a
   20-digest fixture before and after; if the bounded `memory.md` plus five
   entries exceeds today's size, lower the entry count (spec open question 3) in the same PR.
3. **Digest resolution (PR 2).** ADR-0019 is extended from "which provider"
   to "which memory"; the N1 regression (live session instead of digested
   session) is the exact bug F3 names. The `DigestSubject` must be read
   from the digested session's own `session.json`, never from
   `getCurrentSession()`.
4. **Content protection (PR 5, PR 6).** The notes tab and the review sheet
   must live inside the existing protected panel and base windows; no new
   `BrowserWindow`. A test asserts no new window registration; the progress
   entry records a live check with a screen recording.
5. **Dual-read drift (PR 2–6).** Two storage layouts for one release.
   Mitigation: every PR runs the legacy test ("a profile session still
   starts and digests") until PR 7 deletes it on purpose.
6. **Hand-edited `memory.md` (PR 1).** If the provenance comments do not
   survive the owner's editor, ADR-0042's reopen condition applies; decide
   in PR 1 with the round-trip test before PR 2 builds on the format.

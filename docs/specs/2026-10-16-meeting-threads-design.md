# Meeting threads and assistant styles — design

> **Superseded in part (2026-10-16):** [Profiles, threads, and frictionless session launch](2026-10-16-profiles-threads-and-session-launch.md) and ADR-0048 replace the minimal-style model, launch/default relationship, migration assumptions and ambiguous carried-item semantics. This body is preserved as designed; do not execute its plan unchanged. The replacement is not implemented by this documentation change.

**Status:** design merged in #146; still a design record. Nothing here is
implemented (checked 2026-10-16; ADR-0042 to ADR-0045 are proposed, the plan is
`docs/plans/2026-10-16-meeting-threads.md`). Builds on the product flow in
`2026-10-15-meeting-threads-memory-ui-brief.md` (#142) and supersedes the
"profile is the series" framing of `2026-10-15-home-profiles-recurring-calls.md`
(#141). Backlog: csdev19/invisible-assistant#144.

## Summary (one minute)

A **meeting thread** becomes the entity that owns a recurring conversation:
its calls, what is still open, what was decided, the notes written before
and during each call, and the memory Assist reads. An **assistant style** is
a reusable set of response instructions kept in Settings and linked from
threads; changing a style never moves history. A **session** records one call
and names the thread it belongs to, or none for a quick call. Today's
**profile** mixes both roles in one folder; it is split into a thread and a
style through an explicit, previewed migration the owner confirms. Storage
stays markdown and JSON folders under `userData`, written through the same
atomic, revisioned primitives profiles and sessions use. There is no database.

| #   | Decision                                                                                                                                                                                                                                                                                        | Why                                                                                                                                                          | ADR         |
| --- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------- |
| 1   | A thread is a folder `meetings/<slug>/` holding context, checklist, reference notes, `history.md` and a new `memory.md`; it is the only owner of conversation memory                                                                                                                            | Memory must survive style edits and belong to the conversation it came from; a folder of markdown keeps it inspectable and hand-editable like profiles today | 0042 (new)  |
| 2   | Code, IPC and disk say `meeting`/`meetings`; the UI says "thread" and "Meetings"                                                                                                                                                                                                                | `thread:*` already names the live session event log (`thread.ts`, `IPC_CHANNELS.threadGetEvents`); reusing the word in code would alias two unrelated things | —           |
| 3   | A style is `styles/<slug>/style.md`: name, optional model, instructions body. Confidentiality and the local-model override stay on the thread                                                                                                                                                   | Instructions are reusable across conversations; "nothing about this client leaves the Mac" is a property of the conversation, so it travels with the thread  | 0043 (new)  |
| 4   | `session.json` gains `meetingSlug: string \| null` and `styleSlug`; `profileSlug` is kept on old records and never rewritten                                                                                                                                                                    | A session must say which memory it feeds; old records stay readable by old readers during the transition (ADR-0019's digest reads the session's own record)  | reuses 0019 |
| 5   | Assist's stable prefix becomes: style instructions → thread context → `memory.md` (bounded) → reference notes → the last 5 `history.md` entries. `history.md` still keeps 20 entries on disk (D17)                                                                                              | Memory is the useful part; twenty raw digests are not. N8 holds: nothing in the prefix depends on the clock or the conversation                              | 0042        |
| 6   | The digest keeps its prompt and ADR-0019's resolution, appends to the thread's `history.md` with the session id in the heading, and derives **pending suggestions** (open items, agreements) by parsing its own output; `memory.md` changes only when a person accepts, edits or dismisses them | No new model call, no silent memory writes, review stays cheap                                                                                               | 0045 (new)  |
| 7   | Preparation notes (`meetings/<slug>/prepare.md`) move into the session's `notes.md` when the call starts; in-call notes autosave to `sessions/<id>/notes.md`, reach Asks as the person's own words, and are never promoted into `memory.md` without review                                      | The owner wants to take notes in Yui; a note is a hypothesis, not an agreed fact                                                                             | 0045        |
| 8   | Carried items are session checklist rows with `source: "carried"`, `from` and `fromAt`; "bring to this call" and "done" are separate controls and separate writes                                                                                                                               | Selecting is not resolving; the origin date is what makes a carried item trustworthy                                                                         | 0042        |
| 9   | Profiles become threads and styles through `meetings:migrate-preview` / `meetings:migrate-apply`: a preview per profile, owner confirmation, a journal for idempotence, sessions assigned per the preview, ambiguous ones left ungrouped                                                        | ADR-0006 and ADR-0028 reject silent data movement; this is same-app, explicit and resumable                                                                  | 0044 (new)  |
| 10  | Quick call is a session with `meetingSlug: null` and the default style; the reserved `quick-call` profile folder is retired by the migration                                                                                                                                                    | A pseudo-profile existed only because every path was keyed by a profile; threads make the absence of memory a first-class state                              | 0044        |
| 11  | The three-stage setup wizard's O3 creates a thread (name, optional context) with the style suggested by the use case, once threads exist                                                                                                                                                        | First-run value is "the second call remembers the first"; that needs a thread, not a profile                                                                 | —           |

### Open questions

1. **Thread scope.** One recurring meeting per thread (the prototype's assumption) or project-level memory shared by several meetings. Default for v1: one meeting per thread; a later ADR may add project folders above threads.
2. **Review automation.** Suggestions stay pending until reviewed (default), or auto-apply after N days with a visible "applied without review" mark. Default: never auto-apply.
3. **How many history entries Assist sends.** Default 5; measure prompt size on real threads before changing it.
4. **Ask-about-this-thread retrieval.** v1 answers from `memory.md` + history entries only (same material as Assist, no transcript search). Full-text retrieval over transcripts is out of scope and needs its own design.
5. **Commercial hypothesis, recorded, not decided.** The owner floated a credit model: a customer pays USD 20 and receives about USD 10 of provider usage as credits. Managed access, entitlements and metering are a separate design; nothing in this spec depends on it.

### Out of scope

Managed AI access and billing, cloud sync, cross-thread or project-level retrieval, calendar integration, team sharing, automatic migration without confirmation, a database of any kind, transcript full-text search, retention and auto-delete, and any change to transcription, the rail or content protection.

### Failures this must protect against

- A style edit moving, deleting or merging any thread's history or memory.
- Two threads that share a style sharing a single fact, open item or note.
- A session digest appended to the wrong thread (the live one instead of the digested one). ADR-0019's rule extends to threads: the thread is read from the digested session's own record.
- `memory.md` changed by anything other than a reviewed suggestion or an explicit edit; in particular, a digest or an in-call note must never write it.
- A carried item marked done in the new call also changing the old session's checklist.
- The migration running twice, or half-way: every step is journaled and idempotent; a crash resumes, never duplicates.
- A session silently attached to a thread the owner did not confirm in the preview.
- Quick calls acquiring memory or feeding any thread's history.
- The stable prefix depending on the clock or the conversation (N8) once `memory.md` and notes are in it; notes go in the volatile suffix.
- A hand-written frontmatter key in `meeting.md` or `style.md` lost on save; unknown lines round-trip exactly as `profile.md`'s do.

---

## 1. Today, as checked on `main` (`dceea5b`)

| Thing                 | Where                                                                                                                                                       | Shape                                                                                                                                                                                                     |
| --------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Profile               | `userData/profiles/<slug>/`                                                                                                                                 | `profile.md` (frontmatter `name`, `confidential`, `model`; body = instructions), `checklist.md`, `context/*.md`, `history.md`                                                                             |
| Frontmatter           | `packages/overlay-core/src/frontmatter.ts`                                                                                                                  | Three managed keys, every other `key: value` line preserved verbatim                                                                                                                                      |
| Profile I/O           | `packages/overlay-core/src/profile.ts`                                                                                                                      | `readProfileDocument`, `writeProfileDocument`, `readChecklist`, `readHistory`, `listNotes`; all through `writeAtomicRevisioned`                                                                           |
| Session               | `userData/sessions/<id>/`                                                                                                                                   | `session.json` (`sessionId`, `profileSlug`, `startedAt`, `endedAt`, `settings`, `digest`), `events.jsonl`, `transcript.md`, `checklist.json` (`{version:1, items:[{id,text,done,source}]}`), `evidence/*` |
| Digest                | `packages/overlay-core/src/digest.ts`                                                                                                                       | Prompt asks for `## Agreements`, `## Open items`, `## Names and roles`, `## Figures and dates`; appends `## <ISO>` entries to the profile's `history.md`, trimmed to 20                                   |
| Assist payload        | `apps/desktop/src/main/ai/ask-session.ts` ~L253–312, `packages/overlay-core/src/payload.ts`                                                                 | Stable prefix = composed instructions → notes (`context/*.md` + whole `history.md`) → checklist; volatile = transcript → image → question                                                                 |
| Quick call            | `apps/desktop/src/shared/types/profiles.ts`                                                                                                                 | Reserved hidden profile `quick-call`                                                                                                                                                                      |
| Profile IPC           | `profiles:list/get/create/update-document/update-checklist/update-note/delete-note/delete/is-locked`                                                        | Ids only, never paths; mutations return `ProfileOperationResult`                                                                                                                                          |
| Session IPC           | `session:start(profileSlug, settings)`, `session:close`, `session:list-history`, `session:get-events`, `session:generate-digest`, `session:redigest-failed` |                                                                                                                                                                                                           |
| Checklist IPC         | `checklist:get/toggle/add`, broadcast `checklist:changed`                                                                                                   | Seeded from `checklist.md` on first read; `source: "profile" \| "session"`                                                                                                                                |
| Live event log naming | `thread:*` channels, `shared/types/thread.ts`, `features/thread/thread-view.tsx`                                                                            | This is the reason decision 2 avoids the word in code                                                                                                                                                     |

Relevant ADRs: 0006 (no automatic import), 0018 (main owns settings),
0019 (a digest resolves against its own session), 0028 (`userData` directory
is pinned), 0033 (one terminal event per Ask), 0038 (the chosen provider is
the only one called). None of them is contradicted; 0019 and 0028 are
extended, see §6 and §7.

Feature doc to update when this ships:
`apps/documentation/src/content/docs/desktop/settings-and-memory.mdx` ("The
profile is the exception" becomes "the thread is chosen per session").

## 2. State of the art, briefly

- **Granola** groups notes in folders, offers to auto-add future instances of a recurring meeting to the folder once, and answers questions across a folder with citations into transcripts ([folders](https://docs.granola.ai/help-center/sharing/folders/spaces-and-folders.md), [Granola 2.0](https://www.granola.ai/blog/two-dot-zero), [people and company views](https://www.createwith.com/tool/granola/updates/granola-introduces-people-and-companies-views-to-track-meeting-threads-over-time)). The grouping is explicit; the "memory" is retrieval, not a maintained state.
- **Fellow** carries unfinished talking points and action items forward to the next occurrence of a recurring meeting, and keeps a per-series history ([transitioning guide](https://help.fellow.app/en/articles/6131283-transitioning-from-friday-to-fellow), [basics](https://help.fellow.app/en/articles/6446399-fellow-basics), [action items](https://fellow.app/features/action-items)). This is the closest match to "left open" and carried items.
- **Circleback** and **Otter** answer questions over the whole meeting history with references into the exact moment ([Circleback releases](https://circleback.ai/releases), [comparison](https://toolquestor.com/vs/circleback-vs-otterai)); recurring-meeting handling is about joining, not memory. A third-party workflow, [Kollab's recurring meeting memory](https://kollab.im/use-cases/recurring-meeting-memory), reads the latest recording with the previous records to list what changed and which items slipped, which is the shape of §6's suggestions.

What this design takes: explicit grouping with a one-time offer (never inferred), carried items with their origin, sourced answers. What it rejects: cloud-side retrieval over all transcripts (out of scope, and the app's confidentiality policy argues against it) and auto-maintained state with no review.

## 3. Entities and on-disk layout

All files are under the pinned `userData` (ADR-0028). Every write goes through `writeAtomicRevisioned`; every id crossing IPC is a slug, a session id or a filename validated by the same patterns `profile.ts` uses.

### 3.1 Thread: `meetings/<slug>/`

```
meetings/<slug>/
  meeting.md       frontmatter: name, style, confidential, model (all managed), unknown lines preserved
                   body: "Context for this thread" — what Yui should know about this meeting
  checklist.md     recurring checklist, same format as today (seeds each call)
  context/*.md     reference notes, same rules as today (one segment, .md)
  history.md       digest entries; heading becomes `## <ISO> · <sessionId>`; the parser accepts the old `## <ISO>` too
  memory.md        the reviewed state, see 3.4
  prepare.md       preparation notes for the next call (draft; emptied into the session on start)
```

`meeting.md` managed keys extend `frontmatter.ts` with `style` (a style slug). The parser's managed set becomes `name`, `confidential`, `model`, `style`; `profile.md` keeps working because unknown keys are preserved and `style` is simply absent there. `confidential: true` keeps today's meaning: answers and digests for this thread resolve local or refuse (`confidential-policy.ts`), regardless of style.

Slug rules are `profile.ts`'s: derived once from the name, immutable, `^[a-z0-9]+(?:-[a-z0-9]+)*$`.

### 3.2 Style: `styles/<slug>/style.md`

```
styles/<slug>/style.md
  frontmatter: name, model (optional; a style may prefer a model, the thread's `model` wins when set)
  body: instructions (what today is a profile's body)
```

Seeded on first run with one style, `general` (name "General", body `PROFILE_INSTRUCTIONS_SEED`). A thread always names a style; deleting a style in use is refused with the list of threads using it (`styles:delete` returns `{kind: "in-use", threads: [...]}`). Styles have no checklist, notes, history or memory, by construction: the folder has one file.

### 3.3 Session additions: `sessions/<id>/`

```
session.json   + meetingSlug: string | null   (null = quick call)
               + styleSlug: string             (snapshot at start, like `settings`)
               + title?: string                (person-given; History shows it instead of the timestamp)
               profileSlug stays on old records, untouched; new records do not write it
notes.md       preparation notes (prepended once, with a `## Before the call` heading) + in-call notes
checklist.json items gain source "carried" with `from: <sessionId>` and `fromAt: <endedAt>`; version stays 1, readers accept unknown sources by skipping them
review.json    { version: 1, suggestions: [{ id, kind: "decision" | "resolve" | "open-item", text, sourceSessionId, sourceAt, verdict: "pending" | "accepted" | "edited" | "dismissed", editedText? }] }
```

`SessionMetadata` in `session-store.ts` gets the three fields; `isSessionSettings` is untouched. `readSessionMetadata` normalises an old record to `meetingSlug: metadata.profileSlug` **only after** the migration journal says that profile became a thread (§7); before that, old records read as `meetingSlug: null` with `legacyProfileSlug` set, so nothing is attached implicitly.

### 3.4 `memory.md`: the reviewed state

A markdown document with two managed sections and bullet items; a hand edit is a legitimate write.

```
## Open items
- Confirm the release date <!-- since 2026-10-12 · session 2026-10-12T14-02-11-ab12 · owner: Ana -->
- Decide who runs the smoke test <!-- since 2026-10-14 · session 2026-10-14T09-10-00-cd34 -->

## Decisions
- Release goes to staging first, production after a passing smoke test <!-- 2026-10-14 · session 2026-10-14T09-10-00-cd34 · current -->
- Staging access for the team <!-- 2026-10-12 · session …-ab12 · resolved 2026-10-14 · session …-cd34 -->
```

The HTML comment carries the provenance so the visible text stays readable in any editor; the parser (`packages/overlay-core/src/memory.ts`, new) reads `since`, `session`, `owner`, `resolved` and `current` tokens, ignores anything else, and round-trips unknown bullets as plain items without provenance. Bounds, enforced on write: at most 40 open items and 40 decisions; resolved items beyond the newest 20 are dropped from the file (they remain in the sessions they came from). The parser never throws on a hand-edited file; an unparseable line is kept as text.

Writers of `memory.md`: `meetings:resolve-review` (§6), `meetings:update-memory` (explicit edits from the thread overview), `checklist:toggle` on a carried item (marks the open item resolved with today's session as source), and the migration (§7, open items only, from the newest digest). Nothing else.

## 4. IPC and `DesktopApi`

New channel groups, same conventions as `profiles:*` (ids only, `ProfileOperationResult`-shaped results renamed `OperationResult<T>`):

| Group                                                                                                                                         | Purpose                                                                                                                                                                                                                                       |
| --------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `meetings:list`                                                                                                                               | `MeetingSummaryDto[]`: slug, name, styleSlug, confidential, callCount, lastCallAt, openItemCount, lastLine (first open item or last decision), computed from directory listings, `memory.md` and the sessions index; never from note contents |
| `meetings:get`                                                                                                                                | Document + checklist + notes + memory + prepare + the last 5 history entries, one round trip                                                                                                                                                  |
| `meetings:create`, `meetings:update-document`, `meetings:update-checklist`, `meetings:update-note`, `meetings:delete-note`, `meetings:delete` | Mirrors of the profile calls                                                                                                                                                                                                                  |
| `meetings:get-prepare`, `meetings:set-prepare`                                                                                                | The draft for the next call; revisioned                                                                                                                                                                                                       |
| `meetings:update-memory`                                                                                                                      | Full-document revisioned replace of `memory.md` after an explicit edit                                                                                                                                                                        |
| `meetings:get-carryover`                                                                                                                      | `{ items: [{ id, text, since, sessionId }], fromSessionId, digestState }`: the open items of `memory.md` plus unchecked `source: "session"` reminders of the last ended session, deduplicated by normalised text                              |
| `meetings:assign-sessions`                                                                                                                    | `{ sessionIds, meetingSlug }`: writes `meetingSlug` into each `session.json`; never touches memory (S8: "Calls added. Review available summaries to prepare thread memory.")                                                                  |
| `meetings:list-review`, `meetings:resolve-review`                                                                                             | Pending suggestions across the thread's sessions; `resolve` takes one verdict and performs the `memory.md` write for accepted/edited                                                                                                          |
| `meetings:ask`                                                                                                                                | S9: an Ask whose stable material is the thread's memory and history and whose volatile part is the question only; same `ask:*` terminal contract (ADR-0033)                                                                                   |
| `meetings:migrate-preview`, `meetings:migrate-apply`, `meetings:migrate-status`                                                               | §7                                                                                                                                                                                                                                            |
| `styles:list`, `styles:get`, `styles:create`, `styles:update`, `styles:delete`                                                                | `delete` refuses `in-use`                                                                                                                                                                                                                     |
| `notes:get`, `notes:set`, broadcast `notes:changed`                                                                                           | `sessions/<id>/notes.md`; `set` is debounced in the renderer (≈500 ms) and flushed on blur, tab change and session end; cap 50,000 characters                                                                                                 |
| `session:start`                                                                                                                               | Signature becomes `({ meetingSlug: string \| null, carried: string[] }, settings)`; `carried` are carry-over item ids seeded as `source: "carried"`                                                                                           |

Everything is added to `IPC_CHANNELS` and `DesktopApi` in `src/shared/types` first; the renderer never touches Node (CLAUDE.md).

## 5. The Assist payload

`assembleStablePrefix` keeps its signature. What `ask-session.ts` feeds it changes:

```
instructions = composeInstructions({ locale, styleInstructions, threadContext })
notes        = [ { title: "Memory", content: memory.md bounded (3.4) },
                 ...context/*.md,
                 { title: "History", content: last 5 history entries } ]
checklist    = the session's checklist (today's seed rules + carried rows)
```

The volatile suffix gains one block before the question: `## My notes for this call` with the tail of `notes.md` (last 4,000 characters), labelled so the model attributes it to the person. Notes are volatile because they change during the call; putting them in the prefix would break caching and N8.

For a quick call: no memory, no history, no context, the default style's instructions, notes still included.

`composeInstructions` gains `threadContext` as a second profile-like block after the style; the layered prompt's core and base instructions are unchanged (`core-instructions.ts`, `base-instructions.ts`).

## 6. The digest and the review

`runSessionDigest` keeps D24's attempt accounting, the prompt, the deadlines and ADR-0019's provider resolution; what changes:

1. The subject is read from the session record: `meetingSlug` → `meeting.md` (confidential, model); `null` → the default style, not confidential. The `DigestProfileForProvider` type becomes `DigestSubject { kind: "meeting" | "none", slug?, confidential, model? }`.
2. On success it appends to `meetings/<slug>/history.md` with the heading `## <ISO> · <sessionId>`, or, for a quick call, writes `sessions/<id>/digest.md` and appends nowhere.
3. It then parses its own summary: bullets under `## Open items` become `open-item` suggestions, bullets under `## Agreements` become `decision` suggestions, and any open item of `memory.md` whose normalised text appears in the agreements becomes a `resolve` suggestion. They are written to `sessions/<id>/review.json` as `pending`. No second model call; false positives are cheap because nothing is applied.
4. `memory.md` is not touched by the digest.

The after-call review (S6 in the brief) lists `review.json`; accept and edit write through `meetings:resolve-review` into `memory.md` with the session as source; dismiss only records the verdict. "Review later" leaves them pending; the thread overview shows a count. Failed or refused digests produce no suggestions and keep notes and transcript readable.

In-call checklist: ticking a `carried` item during a call writes the session checklist as today and queues a `resolve` suggestion for that open item rather than editing `memory.md` directly, so the person reviews it after the call with everything else. Preparation and in-call notes never generate suggestions by themselves.

## 7. Migration: profiles → threads and styles

Explicit, previewed, journaled, resumable. Nothing moves on launch.

**Trigger.** After the feature ships, Home and Meetings show one entry point, "Organise your profiles", while `userData/profiles/` contains any profile other than `quick-call`. The old Profiles screen stays read-only during that period.

**Preview** (`meetings:migrate-preview`), per profile:

| From                                                                    | To                                                                                                                                                                                                                       |
| ----------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `profile.md` body (instructions)                                        | A new style named after the profile, unless the body equals `PROFILE_INSTRUCTIONS_SEED` or `LEGACY_BASE_INSTRUCTIONS_V1` (then the thread uses `general`). The owner can rename or pick an existing style in the preview |
| `profile.md` frontmatter `name`, `confidential`, `model`, unknown lines | `meeting.md` with the same slug; `style` set to the style above                                                                                                                                                          |
| `checklist.md`, `context/*.md`, `history.md`                            | Moved (renamed) into `meetings/<slug>/`                                                                                                                                                                                  |
| Newest `history.md` entry's `## Open items`                             | `memory.md` open items, with that entry's session as source when the heading has one, else the entry date                                                                                                                |
| Sessions with `profileSlug === slug`                                    | Listed with date and first line; **checked by default**, because the owner used profiles as series; any the owner unchecks stay ungrouped (`meetingSlug: null`, `legacyProfileSlug` kept)                                |
| `quick-call` profile                                                    | Retired: its sessions become `meetingSlug: null`; the folder is removed after the journal confirms every session was rewritten                                                                                           |

**Apply** (`meetings:migrate-apply`) runs per profile, writing `userData/migrations/profiles-to-meetings.json` before each step (`{ profile, step: "style" | "meeting" | "files" | "sessions" | "done" }`). A crash resumes from the journal; a step that already happened is detected by its result (the target exists with the expected revision) and skipped. The old `profiles/<slug>/` folder is removed only at `done`. Running apply with an empty preview is a no-op.

**What is not done.** No session is attached that the preview did not show checked. No transcript is re-digested. `history.md` entries keep their original headings. Profiles created by hand after the migration are not migrated again automatically; the entry point reappears.

ADR-0006 forbids importing another application's data automatically; this is the same application, explicit and confirmed, so it is not reopened. ADR-0028 pins the `userData` directory; nothing here moves it, and the per-folder moves stay inside it.

## 8. Surfaces, as state and data only

The prototypes (`Yui Meetings`, `Yui Onboarding v2` in Claude Design) own the visuals. What each surface reads and writes:

- **Home (S1):** `meetings:list` for cards (name, lastCallAt, lastLine, openItemCount); Quick call; New thread. Start goes through `session:start` with `carried` from the thread overview's selection.
- **Meetings library (S2):** `meetings:list` + `session:list-history` with `meetingSlug` and `title`; multi-select ungrouped sessions → `meetings:assign-sessions`.
- **Thread overview (S3):** `meetings:get`; "Where we left off" is derived in the renderer from `memory.md` and the newest history entry (no model call); Bring = selection kept in renderer state until Start; Done = `meetings:resolve-review`-style write marking the open item resolved; preparation notes → `meetings:set-prepare`; pending review count from `meetings:list-review`.
- **Session detail (S4):** events as today, plus `notes:get`, `title` rename via a new `session:rename`, and `meetings:assign-sessions` for one session.
- **Live panel (S5):** a `notes` tab (`PANEL_TABS`), `notes:get/set`, checklist with carried rows showing `fromAt`; the thread name and style in the header come from `session:get-current`.
- **After-call review (S6):** `meetings:list-review` for this session, `meetings:resolve-review` per suggestion, "Review later" leaves them pending.
- **New thread (S7):** `meetings:create` with `{ name, styleSlug, context? }`.
- **Organise calls (S8):** §7 preview/apply and `meetings:assign-sessions`.
- **Ask about this thread (S9):** `meetings:ask`.
- **Settings › Assistant styles:** `styles:*`; "Used by" from `meetings:list`.
- **Setup wizard O3:** `styles:list` for the suggestion, `meetings:create` on "Create thread".

## 9. Delivery plan

Dependency: `feat/setup-wizard-three-stages` (the wizard PR) merges first; PR 3 below changes its O3 action from `profiles.create` to `meetings.create`.

1. **PR 1, pure package.** `packages/overlay-core/src/meeting.ts`, `style.ts`, `memory.ts`, the `style` frontmatter key, history heading with session id (parser accepts both), carry-over derivation, review parsing from a digest; tests only, no app wiring. No behaviour change for users.
2. **PR 2, main and the contract.** `IPC_CHANNELS` and `DesktopApi` additions; `MeetingStore`, `StyleStore`, `SessionNotesStore`, `ReviewStore` in `src/main`; `session.json` fields; `session:start` new signature; Ask and digest read a meeting when `meetingSlug` is set and a profile otherwise (dual read, for one release); default style seeded in `bootstrap()`. Feature flag off in the renderer.
3. **PR 3, Meetings and migration.** Meetings library, thread overview (read-only memory, preparation notes, Bring/Done), New thread, Settings › Assistant styles, the migration preview/apply flow, wizard O3 creates a thread. Profiles screen becomes read-only with the "Organise your profiles" entry.
4. **PR 4, notes and carried items.** Live panel Notes tab, `notes.md` in Asks and in the digest input, carried rows in the session checklist with origin, Home start with `carried`.
5. **PR 5, review and session detail.** `review.json` from the digest, after-call review, pending count on the thread, session detail with notes and rename, `meetings:assign-sessions` from History.
6. **PR 6, retire the dual read.** Once the migration has run on the owner's machine and the journal says `done` for every profile: remove profile reads from Ask and digest, remove the Profiles screen, add `meetings:ask` (S9). Update `settings-and-memory.mdx` and the README.

Each PR carries its own tests at the layer it touches; PR 1 and PR 2 are where the "failures this must protect against" list becomes test names.

## 10. Sources and unverified claims

- Owner statements (2026-10-15/16, chat): threads manage a series of meetings; no database; change the code where needed; the credit model hypothesis.
- Briefs #141 and #142, and their prototypes.
- Unverified: prompt size after decision 5 on a real thread with 20 digests (measure in PR 2); whether `memory.md` HTML-comment provenance survives the owner's preferred markdown editor (check with one hand edit in PR 1's tests and once manually).

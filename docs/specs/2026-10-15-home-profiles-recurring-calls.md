# Home, profiles as recurring calls, and in-call notes — refinement brief

> **Superseded (checked 2026-10-16).** The "profile is the series" framing was replaced by
> meeting threads (`2026-10-16-meeting-threads-design.md`, ADR-0042 to ADR-0045, all still
> proposed). Of this brief only what its own header lists shipped: the setup wizard (#95), the
> Parakeet download (#90) and the Home no / one / many states (#132). In-call notes, recurring-call
> profiles and the rest were not built.

**Status:** Draft for refinement. Not approved, not implemented. Written to be
handed to another model or reviewer for refinement before it becomes a spec
with ADRs. Every "today" statement below was checked against `main` at
`17a6e11` (2026-10-15); every "proposal" is a proposal.

**Origin:** the parked design on `wip/onboarding-home-profiles` (PR #89, ten
screenshots: Home with three profiles, setup wizard, Home with no / one / many
profiles) plus the owner's answers on 2026-10-15. The wizard (#95), the
Parakeet download (#90) and the no / one / many Home states (#132) already
shipped; this brief covers what is left and what the owner added.

---

## One-minute block

**Summary.** Turn Home from a settings form into "who are you meeting?":

- Settings leave Home and become read-only defaults.
- Each profile card shows a tag and its call count.
- A "Yui will bring to this call" panel shows what was left open last time, the checklist, the notes and a one-line memory of the last call.

The product idea underneath is that **a profile is a recurring call**, a
series that continues where the last call stopped. The owner also added a new
feature: **in-call notes**, a plain notes pad inside the panel. It is saved
with the session and folded into that call's memory, so the person never
leaves Yui for a notes app.

| #   | Decision (proposed)                                                                                                                                              | Why                                                                                   | ADR                                   |
| --- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------- | ------------------------------------- |
| A   | Home shows defaults as one read-only line plus "Change in Settings". Per-call changes happen in the rail (mic, display) or through the profile (answer location) | Home stops being a form; the rail already changes mic and display live (#136)         | Reuses ADR-0018 (main owns settings)  |
| B   | The answer location for a call comes from the profile, never from Home                                                                                           | One place decides it; confidential and local overrides already live on the profile    | None (existing behaviour)             |
| C   | Card meta line reads "Call 5 · last 3 Sep", derived from History                                                                                                 | The design's "Call 5 in Acme renewal" repeats the card title                          | None                                  |
| D   | `tags:` frontmatter key, comma-separated, free text; tags drive a filter row and search                                                                          | The owner wants dynamic filtering; free text does not box anyone in                   | **New ADR**: tags as profile metadata |
| E   | "Left open" v1 = last session's unchecked reminders + the last digest's `## Open items` bullets, parsed (no extra LLM call)                                      | Both already exist on disk; reliable and free                                         | **New ADR**: carried-over items       |
| F   | Last-call memory line in the panel, from the profile's latest `history.md` entry                                                                                 | The memory between calls already exists; Home just does not show it                   | None                                  |
| G   | In-call notes: a Notes tab in the panel, autosaved to `sessions/<id>/notes.md`, sent to Asks, folded into the digest                                             | Owner's request: never leave Yui to take notes                                        | **New ADR**: session notes            |
| H   | `profiles:list` returns counts and history-derived fields, so Home makes one request                                                                             | Today counts need a full `profiles.get` per profile, which reads every note's content | None                                  |
| I   | Notes in the panel are `.md` only                                                                                                                                | That is what the app supports; the design's `.pdf` row is dropped                     | None                                  |

**Open questions** (each is detailed in §11):

1. Is the in-call notes pad a 5th panel tab, or a section inside the Checklist tab?
2. Do in-call notes land in the profile's memory (`history.md`) automatically, or only on an explicit "Keep in profile"?
3. Is "Left open" pre-checked or unchecked by default?
4. Single tag or several per profile?
5. Is "Call N" counted from every session with the profile, or only sessions that produced speech?
6. Does a carried-over item keep its origin date ("from 3 Sep") inside this call's checklist?

**Out of scope:**

- Retention / auto-delete.
- Confidential-profile hardening; the owner dropped it.
- PDF or other non-markdown notes.
- Extracting commitments with an extra LLM pass (v2, after a replay eval suite exists).
- Profile templates per tag.
- Any change to transcription, the rail, or content protection.

---

## 1. Today: facts this brief builds on

### 1.1 Profile on disk

`<userData>/profiles/<slug>/`, where userData is `~/Library/Application Support/desktop`:

| File           | Content                                                                                                                                                                                                                                           | Written by              |
| -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------- |
| `profile.md`   | Frontmatter + instructions body. Managed keys: `name`, `confidential`, `model`. Any other `key: value` line is preserved verbatim (`packages/overlay-core/src/frontmatter.ts`). No YAML: a hand-written parser, `key: value` lines only, no lists | Profile editor          |
| `checklist.md` | One `- item` bullet per line                                                                                                                                                                                                                      | Profile editor          |
| `context/*.md` | Notes. Any single-segment `.md` name since #139                                                                                                                                                                                                   | Profile editor          |
| `history.md`   | Post-call digests, one `## <ISO timestamp>` heading per entry, **last 20 kept** (D17, `appendDigestToHistory` in `packages/overlay-core/src/digest.ts`)                                                                                           | Digest at session close |

The digest prompt (`DIGEST_INSTRUCTIONS`, `digest.ts:84`) asks for these
sections, in this order, omitting empty ones: `## Agreements`, `## Open items`,
`## Names and roles`, `## Figures and dates`. It covers only what was said, in
10–15 lines.

**`history.md` is already sent to every Ask that uses profile material**
(`apps/desktop/src/main/ai/ask-session.ts:289`). The call-to-call memory
exists today; Home simply never shows it.

"Quick call" is a reserved, hidden profile with slug `quick-call`
(`src/shared/types/profiles.ts:25`).

### 1.2 Session on disk

`<userData>/sessions/<sessionId>/`:

| File                    | Content                                                                                                                                                                                                                               |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `session.json`          | `sessionId`, `profileSlug`, `startedAt`, `endedAt`, the settings used, `digest: {status, attempts, completedAt}`                                                                                                                      |
| `events.jsonl`          | Speech, screenshots, asks, gaps                                                                                                                                                                                                       |
| `transcript.md`         | Human-readable transcript                                                                                                                                                                                                             |
| `checklist.json`        | `{version:1, items:[{id, text, done, source}]}`. Seeded from the profile's `checklist.md` on first read. `source` is `"profile"` (id `p-<content hash>`) or `"session"` (a reminder added during the call, id `s-<uuid>`). Since #134 |
| `evidence/<askId>.json` | The exact prompt each Ask sent                                                                                                                                                                                                        |

### 1.3 Home today

`apps/desktop/src/renderer/src/features/home/home-page.tsx`:

- Loads `profiles.list()`, which returns `{slug, name, confidential, model?}` only.
- Loads the sessions list to compute "last used" per profile (`profile-order.ts`).
- Calls `profiles.get(slug)` **for the selected profile only**, to show "N notes · N checklist items". `get` returns the full document, every note's full content, and the checklist.
- Renders six setting rows (answers, model, transcription, audio, display, …; lines 478–762) plus Start.

### 1.4 Panel today

Tabs: `answers`, `thread`, `checklist`, `recaps` (`src/shared/types/session-window.ts:62`).
The panel is content-protected and focusable, since the composer takes typing.

### 1.5 Per-profile answer location (already exists)

A profile can force answers to stay on this Mac: the `model` frontmatter, or
`confidential`. Home already shows "This profile keeps answers on this Mac" /
"This profile is confidential, so answers stay on this Mac"
(i18n `profiles.cloudProfileOverride` / `cloudProfileConfidential`).

---

## 2. A — Settings leave Home

**Problem.** Home shows every setting each time the app opens, so a person
re-reads a form before every call.

**Proposal.**

- Remove the six setting rows from Home.
- Add a **footer line** at the bottom of the main column, all read-only: `Mic + call audio · Display 2 · Answers in cloud · Gemini 3.8 Flash`. Under it, "From your defaults. **Change in Settings**", which opens Settings at the right section.
- Put **Start call** at the bottom right with its shortcut hint `⌘↵`. The shortcut is local to the main window, not global.
- Add a **DEFAULTS** block to the sidebar footer with two status lines:
  - `● Transcript on this Mac`, green when the Parakeet model is installed, amber while it downloads, red when missing.
  - `● Answers in cloud · <model>`, amber for cloud and green for local; or `Answers on this Mac`.

**Parameters.**

| Parameter                               | Value                                                                                   | Note                                                                            |
| --------------------------------------- | --------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------- |
| Footer items                            | audio mode, capture display name, answer location + model                               | Each derived from `settings.json`, then overridden by the selected profile (§3) |
| Footer when a profile overrides answers | `Answers on this Mac · from profile`                                                    | The override must be visible before Start                                       |
| Display label                           | Display name from `screen.getAllDisplays()`, the same source as the rail popover (#136) | Falls back to "Primary display"                                                 |
| Start shortcut                          | `⌘↵` (macOS), `Ctrl+Enter` (Windows)                                                    | Disabled while profiles load, or with no selection                              |
| Sidebar status colours                  | green ok / amber attention / red blocked                                                | Same tokens as the rail health dots                                             |

**Edge cases.**

- Transcription model not downloaded: the footer shows "Transcript: download needed" as a link to Settings, and Start is disabled with a reason.
- No answer key configured: the footer shows "Answers: add a key" as a link to Settings.

**Rejected alternative.** Footer items that open a per-call popover to change
them just for this call. That reintroduces the form in another shape, and the
rail already covers mic and display mid-call.

**Acceptance.**

- Home has no setting controls.
- Every value in the footer matches what the session will actually use, including profile overrides.
- `⌘↵` starts the call.
- The sidebar DEFAULTS block reflects the model download state live.

---

## 3. B — Where answers run for a call

**Owner's question: "¿cómo?"** The answer:

- Answers run where the **default** in Settings says.
- A profile can override that default: `model:` set to a local model, or `confidential: true`. Then every call with that profile keeps answers on this Mac.
- Home never changes it; the footer only shows the result.
- For a sensitive recurring call, the person sets it once on the profile.

**Cost accepted.** A quick call (no profile) that should be local for once
needs a trip to Settings. That is rare, and keeping one source of truth is
worth it.

**Acceptance.** Selecting a profile with a local override changes the footer
to "Answers on this Mac · from profile" before Start, and the session uses it.

---

## 4. C — Card meta: "Call 5 · last 3 Sep"

**Problem.** The design's "Call 5 in Acme renewal" repeats the title right
above it.

**Proposal.** The card's second meta line reads `Call 5 · last 3 Sep`, where 5
is the number of the call about to start. A profile never used reads `First
call`.

**Parameters.**

| Parameter            | Value                                                                                                                                                                                                                                                                            |
| -------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| N                    | (count of sessions in History with `profileSlug === slug`) + 1                                                                                                                                                                                                                   |
| Which sessions count | Open question 5. Proposal: sessions with `endedAt` set and at least one speech event, so a session started by mistake does not inflate the count. `session.json` would need a cheap `speechCount` or `hadSpeech` flag written at close, so the list needs no `events.jsonl` read |
| "last" date          | `endedAt` of the most recent counted session, formatted like History (locale-aware, short)                                                                                                                                                                                       |
| Quick call card      | Keeps "No profile — just listen and answer"; no count                                                                                                                                                                                                                            |
| i18n                 | en `Call {n} · last {date}`, es `Llamada {n} · última {date}`. No ordinals, which avoids per-locale ordinal rules                                                                                                                                                                |

**Acceptance.** The number and date match History. Deleting a session in
History lowers the count.

---

## 5. D — Tags and dynamic filtering

**Owner:** a tag works and enables dynamic filtering.

**Proposal.**

- A new managed frontmatter key: `tags: sales, acme` (comma-separated, because the parser has no lists).
- Edited in the profile editor as chips with an input. It suggests tags already used by other profiles.
- The card shows the **first** tag as its chip; the rest show in the profile editor and the list view.

**Parameters.**

| Parameter     | Value                                                                                                                                                                | Note                                                                                        |
| ------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| Storage       | `tags:` line in `profile.md` frontmatter                                                                                                                             | Becomes the 4th managed key in `frontmatter.ts`. Hand-written files without it keep working |
| Normalisation | trim; collapse inner spaces; case-insensitive identity (keep the first-seen casing for display); max 24 chars per tag; max 8 tags per profile                        | Reject `,` inside a tag (it is the separator)                                               |
| Chip colour   | Deterministic: hash of the lower-cased tag over a fixed palette of ~6 tokens that pass contrast on the dark shell                                                    | The same tag is the same colour everywhere                                                  |
| Filter row    | Above the profile list in the many-profiles view (and above the cards when there are more than 3 profiles): one chip per distinct tag, multi-select = OR, plus "All" | Counts per chip optional                                                                    |
| Search        | Matches name or tag; `#sales` matches tag only                                                                                                                       | Reuses the existing "Find a profile" box (#132)                                             |
| Order         | Most recent first (existing `orderByRecent`), filtering never reorders                                                                                               |                                                                                             |

**Open question 4.** Single or multiple tags. Multiple is proposed: filtering
is the stated goal, and a profile can be "interview" and "acme" at once.

**Not now.** Templates per tag (an "Interview" profile starting with preset
instructions and checklist). The format does not block it later.

**Acceptance.**

- Adding a tag in the editor persists to `profile.md` and survives a hand edit of other lines.
- The filter row narrows the list.
- Search by `#tag` works.

---

## 6. E — "Left open" (carried-over items)

**Problem.** The design's "Left open" only re-offered unchecked checklist
items. Two things make that weak:

1. **Unchecked _profile_ items come back anyway.** Every new session's checklist is re-seeded from `checklist.md` (#134), so offering them as "left open" duplicates the checklist column.
2. **What really stays open is said out loud** ("send the SOC 2 report before Friday") or typed as a reminder during the call.

**Proposal, v1 (no new LLM call).** When a profile is selected on Home, find
its **most recent ended session S** and build candidates from:

| Source             | Taken from                                                                                  | Label in UI        |
| ------------------ | ------------------------------------------------------------------------------------------- | ------------------ |
| Reminders not done | `S/checklist.json` items with `source: "session"` and `done: false`                         | "Reminder"         |
| Digest open items  | The `history.md` entry written for S: the bullets under its `## Open items` section, parsed | "From the summary" |

Unchecked items with `source: "profile"` are **excluded** (reason 1).

**Matching a digest entry to S.** Today a `history.md` entry carries only a
timestamp. Proposal: the digest writes the session id into the entry heading
(`## <ISO> · <sessionId>`). The parser regex must accept both the old and the
new heading. Fallback for old entries: the entry whose time is within
[S.endedAt, S.endedAt + 10 min].

**Parsing `## Open items`.** Lines starting `- ` or `* ` until the next `## `.
Strip markdown emphasis. Drop empty lines and lines over 200 chars, truncating
with an ellipsis. At most 8 items.

**Behaviour.**

- The panel column header reads `LEFT OPEN · LAST CALL 3 SEP`.
- Each candidate is a checkbox. **Checked = carried into this call's checklist** when the session starts.
- Items are deduplicated against this call's profile checklist by normalised text.
- Default state is open question 3. Proposal: **unchecked**, so the person opts in and summary-sourced items are never silently trusted.
- On Start, checked items are written into the new session's `checklist.json` with a new source value `"carried"`. Optional `from: <sessionId>` and `fromAt: <endedAt>` let the checklist row show "from 3 Sep" (open question 6). The checklist schema stays `version: 1`, adding an optional field and a source value, and readers must accept unknown sources gracefully.
- Nothing is written back to the old session.

**Edge cases.**

- No prior session: the column shows "Nothing left open — first call", or hides.
- Digest failed, was refused, or is pending: only reminders show, with a hint "Summary not ready".
- S belongs to the hidden quick-call profile: not applicable, because quick call has no panel.

**v2 (out of scope).** A dedicated extraction of commitments with an extra LLM
pass. It needs the replay eval suite first, to measure false positives.

**Acceptance.**

- With a prior session that had 2 open reminders and a digest with 3 open items, the column shows 5 candidates, minus duplicates.
- Checking 2 and starting puts exactly those 2 in the live checklist, marked "carried".
- Profile items never appear in "Left open".

---

## 7. F — Profile as a recurring call; last-call memory line

**Owner:** "a profile is our own profile, but we can make it a recurring call
so we continue from the last call."

**Framing.** No new entity. A profile already _is_ the series:

- its sessions in History are the episodes;
- `history.md` is the series memory;
- "Left open" (§6) is the hand-off between episodes.

The proposal makes that visible rather than adding a "thread" or "series"
concept, which the parked session also rejected.

**Proposal.**

- The top of the "Yui will bring to this call" panel gets a **"Last time"** line, from the latest `history.md` entry: the first bullet of `## Agreements`, else of `## Open items`, else the entry's first non-empty line, at most ~140 chars. It has a "See all" link to the profile's history.
- The profile editor gets a read-only **History** section listing the `history.md` entries, newest first, each with its date and a link to its session in History.
- Copy across Home and Profiles calls it a series of calls, e.g. Profiles empty state: "A profile is a call you have more than once."

**Parameters.**

| Parameter    | Value                                                           |
| ------------ | --------------------------------------------------------------- |
| Source       | Latest `history.md` entry (already bounded to 20 entries)       |
| When missing | Line hidden                                                     |
| Language     | The entry is in whatever language the digest wrote; shown as is |

**Acceptance.** After a call whose digest wrote "## Agreements - Agreed on a
2-year term", Home shows "Last time: Agreed on a 2-year term" for that
profile.

---

## 8. G — In-call notes (new; owner's idea)

**Owner:** "Apart from the checklist, a super simple note taking. You write
notes on a screen, at the end of the call they are added and we keep them as
history. Why leave for another screen if we can use it as a notes app."

**Proposal.**

- A **Notes** surface in the panel: a plain textarea with markdown typed as text, with no toolbar.
- Autosaved to `sessions/<id>/notes.md`.
- It works like a notes app during the call, and its content becomes part of the call's record and of the series memory.

**Parameters.**

| Parameter                    | Value                                                                                                                                                                                                                                                                | Note                                                                                                                   |
| ---------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| Location                     | Open question 1. Proposal: a 5th panel tab `notes`, next to `checklist`                                                                                                                                                                                              | The panel already has 4 tabs; alternative is a section under the checklist                                             |
| Storage                      | `sessions/<id>/notes.md`, atomic write (`atomic-file.ts`), debounced ~500 ms after typing stops plus on blur and on session end                                                                                                                                      | One writer: the panel                                                                                                  |
| Size cap                     | 50,000 chars; the input shows a counter near the cap                                                                                                                                                                                                                 | Keeps payload bounds sane                                                                                              |
| Timestamp helper             | A shortcut inserts `[mm:ss]`, the call's elapsed time, at the caret                                                                                                                                                                                                  | Optional; ties a note to a moment in the transcript                                                                    |
| Sent to Asks during the call | Yes, as a "My notes for this call" block in the volatile part of the payload, capped at the last 4,000 chars                                                                                                                                                         | The composer placeholder already promises "your notes"                                                                 |
| Fed into the digest          | Yes: the digest input gets `## My notes` after the transcript, and `DIGEST_INSTRUCTIONS` says to treat them as the person's own statements                                                                                                                           | So the summary reflects them                                                                                           |
| Kept as history              | (1) Always: the session keeps `notes.md`; History shows a "Notes" section on the session page. (2) Open question 2: also append the raw notes, capped ~1,500 chars, under the digest entry in `history.md` as `### My notes`, so future calls of the series see them | Proposal: (2) automatically, because that is the owner's "keep as history". Its cost is a larger cached profile prefix |
| Quick call                   | Notes work; they stay with the session only, since a quick call has no profile memory                                                                                                                                                                                |                                                                                                                        |
| Content protection           | The panel is already protected; nothing new                                                                                                                                                                                                                          | Must hold: notes are typed into an invisible window                                                                    |
| Focus                        | Typing needs the panel focused. Opening the Notes tab via shortcut focuses the textarea; Esc returns focus to the call app                                                                                                                                           | Same pattern as the composer                                                                                           |
| Shortcut                     | Proposal: one to open the Notes tab, chosen without colliding with the existing global shortcuts                                                                                                                                                                     |                                                                                                                        |

**Edge cases.**

- App crash mid-call: the last debounced save survives. At most ~500 ms lost.
- Session end while typing: flush before the digest reads it.
- Very long notes: Asks get the tail and the digest gets the whole file, but the history append is capped.

**Rejected alternative.** Writing notes straight into a profile note
(`context/*.md`). That mixes the per-call log with the curated reference notes,
and every Ask would carry stale call notes forever.

**Acceptance.**

- Typing in Notes during a call persists across an app restart.
- An Ask during the call can quote a note.
- The digest of that call mentions a fact that appears only in the notes.
- The session page in History shows the notes.

---

## 9. H — One request for Home (owner asked: "explain better")

**What happens today.** To show "3 notes · 12 checks" on **every** card, Home
would call `profiles.get(slug)` once per profile. `get` returns the full
document and **the full content of every note**. With 10 profiles and a few
long notes each, Home would read and send megabytes over IPC just to print two
numbers per card.

**Proposal.** `profiles:list` returns, per profile:

```ts
interface ProfileSummaryDto {
  slug: string;
  name: string;
  confidential: boolean;
  model?: string;
  // new
  tags: string[];
  noteCount: number;        // context/*.md accepted by isValidNoteFilename
  checklistCount: number;   // non-empty bullets in checklist.md
  callCount: number;        // §4 rule
  lastCallAt: number | null;
}
```

Main computes these from directory listings, `checklist.md` and the sessions
index, never from note contents. The "Yui will bring" panel still calls
`profiles.get(selected)` for the one selected profile, plus one new call for
"Left open" (§10).

**Parameters.** Target well under 50 ms with 20 profiles on an SSD. Main
recomputes on every call, with no cache, unless measured slow.

**Acceptance.** Home with N profiles issues one `profiles:list` and at most
two per-selection requests.

---

## 10. Data and IPC changes (summary)

| Change                                                                                                                       | Where                                                                  |
| ---------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------- |
| `tags:` managed frontmatter key                                                                                              | `packages/overlay-core/src/frontmatter.ts`, `profile.ts`, profile DTOs |
| `ProfileSummaryDto` extended (§9)                                                                                            | `src/shared/types/profiles.ts`, `main/ipc/profiles.ipc.ts`             |
| `session.json`: `hadSpeech` (or `speechCount`) written at close                                                              | `session-store.ts`                                                     |
| `history.md` heading `## <ISO> · <sessionId>`, parser accepts both shapes                                                    | `digest.ts`                                                            |
| Checklist item source `"carried"` + optional `from`, `fromAt`                                                                | `src/shared/types/checklist.ts`, `session-checklist-store.ts`          |
| New IPC `profiles:get-carryover(slug) → {fromSessionId, endedAt, items:[{text, origin:"reminder"\|"summary"}], digestState}` | main + preload + `DesktopApi`                                          |
| Session start accepts `carried: string[]` and seeds them                                                                     | session start IPC                                                      |
| `sessions/<id>/notes.md` + IPC `notes:get/set` + `notes:changed`                                                             | new `main/notes/`, preload                                             |
| Panel tab `notes`                                                                                                            | `PANEL_TABS`                                                           |
| Payload: "My notes for this call" block                                                                                      | `payload.ts`, `ask-session.ts`                                         |
| Digest input `## My notes`; optional `### My notes` in the history entry                                                     | `digest.ts`                                                            |

All of it keeps the existing invariants:

- The renderer never touches Node; everything goes through the typed `contextBridge` API.
- Profile files stay human-editable markdown, and unknown frontmatter lines are preserved.
- Every new window or surface is content-protected.

---

## 11. Open questions, with the proposed default

1. **Notes placement.** 5th tab (proposed), or a section in Checklist. Against a tab: tab crowding at 580 px panel width. Against the section: the checklist and the notes compete for height.
2. **Notes into `history.md`.** Automatic and capped (proposed), or an explicit "Keep in profile" toggle per call. Against automatic: private scribbles become memory sent to every future Ask of that profile.
3. **"Left open" default.** Unchecked (proposed), or pre-checked. Against unchecked: one extra click per item for the common case.
4. **Tags.** Several per profile (proposed), or exactly one.
5. **Call count.** Sessions with speech (proposed), or every session.
6. **Carried item origin.** Show "from 3 Sep" on the checklist row (proposed), or plain.

## 12. Suggested delivery

1. **PR A**: settings out of Home, footer line, sidebar DEFAULTS, Start `⌘↵` (§2, §3). No spec needed.
2. **PR B**: `ProfileSummaryDto` extension, call count, tags + filter (§4, §5, §9).
3. **PR C**: "Yui will bring" panel: Left open v1, checklist with "+N more", `.md` notes, last-time line (§6, §7).
4. **PR D**: in-call notes (§8).

PR B–D need a spec with ADRs (D, E, G) before code. A replay eval suite
(recorded call audio with expected answers) should exist before §6 v2 or any
Assist prompt change.

## 13. Glossary

- **Profile.** A folder of markdown for a call that happens more than once; the series.
- **Session.** One call; one folder under `sessions/`.
- **Digest.** The post-call summary written into the profile's `history.md`.
- **Reminder.** A checklist item added during a call (`source: "session"`).
- **Carried item.** A reminder or summary open item brought into the next call.
- **Rail / panel.** The in-call windows, both invisible to screen capture.

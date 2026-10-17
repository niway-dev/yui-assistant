# Profiles, threads, and frictionless session launch

**Status:** owner-approved product direction, recorded 2026-10-16. **Partly implemented on `feat/meeting-threads` (2026-10-16), not verified live:** threads, session membership with "Not in a thread", Add to thread / Move, Continue thread, Home's Thread field and Recent threads, the profile's default thread, hand-kept thread memory (commitments with Resolve, decisions, proposals with Accept/Dismiss) and the preparation hand-over at Start — schema in [ADR-0050](../adr/0050-meeting-thread-storage-and-membership.md). Not built: §10 legacy-history transition, §13 Ask order, summary-generated suggestions (§14 step 4), carried commitments, session notes, local-only restrictions (§6). Supersedes the conflicting product model in [the earlier design](2026-10-16-meeting-threads-design.md). The earlier implementation plan requires revision before execution. Backlog: #144. UI execution brief: [interactive prototype prompt](2026-10-16-profiles-threads-ui-prompt.md).

## Summary (one minute)

A profile is reusable help: an engineer, a salesperson, support for a 1:1, or a presentation coach, with instructions and reusable material. A thread connects sessions that continue one subject, independently of the profile used. A session records one occasion with one profile and zero or one thread. Quick call starts with General help and no thread, without an organizational setup wizard. Ungrouped calls remain complete records and can be assigned later. Notes belong to sessions; reviewed memory belongs to threads.

| Decision                                                                                               | Why                                                         | ADR                                   |
| ------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------- | ------------------------------------- |
| Profiles retain reusable instructions, references, and checklist templates                             | A useful helper is more than response style                 | 0048                                  |
| Each session selects a profile and optionally a thread                                                 | Changing help must not change the conversation's identity   | 0048                                  |
| Optional defaults are launch shortcuts, never ownership                                                | Preserve fast starts without mixing clients                 | 0048                                  |
| Ungrouped is a valid permanent state; assignment does not approve memory                               | Immediate use and deliberate continuity                     | 0048                                  |
| Session notes have one stored source, visible through History and threads                              | No divergent copies or automatic promotion of hypotheses    | 0048; retains 0045's review principle |
| Addressed and resolved are distinct actions                                                            | Discussing a commitment does not complete it                | 0048                                  |
| The strongest applicable local-only restriction wins                                                   | Changing a helper cannot weaken protection                  | 0048                                  |
| Legacy profile history becomes read-only and leaves every prompt; new summaries are stored per session | A reusable profile must not carry earlier clients' memories | 0048 amendment                        |
| Every session has a profile; General is the default; no thread means no shared memory                  | Fast start without mixing subjects                          | 0048 amendment                        |

### Open questions

- Exact persistence/IPC schema, atomic assignment and memory-review identifiers need an updated implementation plan. No new schema is implied by the old plan.
- Source snapshots/versioning and later edits to profile references need an implementation contract; historical sessions must retain their recorded profile identity and execution settings.
- Migration needs a fresh preview design and recovery checks. Existing profile membership is not evidence of thread membership.
- Reassignment of a session that already contributed memory is deferred until source removal and dependent memory are specified.

### Out of scope

Automatic thread matching, cross-thread retrieval, automatic memory acceptance, calendar integration, cloud synchronization, rich-text notes, PDF ingestion, switching profiles mid-session, and implementation in this documentation change. Existing Markdown reference support must not be advertised as PDF support.

## 1. Ownership and vocabulary

| Entity  | Owns                                                                                                                                                                  | Does not own                                                        |
| ------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------- |
| Profile | Name, help instructions, reusable reference material, checklist template, optional execution preference/local-only restriction, optional default thread shortcut      | Accumulated conversation memory or all calls made with that helper  |
| Thread  | Name, subject-specific context and references, session membership, reviewed decisions and open items, preparation draft, default profile, confidentiality restriction | A single mandatory profile for all its sessions                     |
| Session | Recorded profile, optional thread membership, execution settings, transcript, answers, summary state, personal notes, session checklist                               | Automatic authority to turn its notes or summary into durable facts |

General is the ready-to-use helper for Quick call, not an organizational prerequisite. A thread is a continuing subject, not necessarily a calendar recurrence or an entire company. One thread may contain Sales discovery, Engineering integration review, and Presentation coaching sessions. Two clients using Sales do not share memory.

Examples:

- Profile: Sales. Thread: Acme renewal. Reference catalog: profile; Acme proposal: thread; today's negotiation notes: session.
- Profile: Technical interviewer. Thread: Candidate A — staff engineer interviews. Candidate B has a separate thread; a shared interview rubric does not join candidates' histories.
- Profile: 1:1 support. Thread: Weekly with Tom.
- Profile: Presentation coach. Thread: November presentation preparation.

Use “Reference material” for reusable documents and “Notes” for personal session writing. A specialized profile is allowed; example content should teach the distinction rather than equate clients with helpers.

## 2. Launch contract

All entry points converge on a compact pre-start summary with editable **Help**, **Thread**, and the effective **Answers run** value. Show why a restriction wins. Organizational setup is never mandatory; actual missing permissions/models/credentials still get actionable readiness errors.

| Entry point        | Profile                                               | Thread                                      | Action                                             |
| ------------------ | ----------------------------------------------------- | ------------------------------------------- | -------------------------------------------------- |
| Quick call         | General                                               | None, even if General has a shortcut        | Start immediately using current effective defaults |
| Start from profile | Selected profile                                      | Its optional default thread, otherwise none | Confirm visible choices and Start                  |
| Continue thread    | Thread's default profile, changeable for this session | The thread explicitly opened                | Confirm visible choices and Start                  |

Rules:

1. An explicit thread entry wins over any profile shortcut. Changing Help while continuing a thread never silently changes the destination.
2. A thread may remember a default profile; a profile may have an optional default thread. Neither creates a mandatory relationship.
3. Profile thread shortcuts start empty. Do not auto-create a “Sales” thread.
4. Changing a selection for this session does not silently update either saved default. Default edits are explicit.
5. Creating a thread requires only its name; a ready General default is available. Context and references are optional.
6. Once started, the session's profile is fixed for this release scope. The thread is recorded for history and memory routing.
7. Quick call is not “do not save”: it produces a complete session without prior thread memory.

Profile-editor copy: **Default thread — optional**; “Preselected when starting from this profile. You can change it before starting.” Remove “Calls with this profile continue the same thread.”

## 3. History and later assignment

History provides Threads and Not in a thread, with access to all calls. Ungrouped is not an error or an inbox that must be cleared. Each ungrouped session keeps title, date, duration, recorded profile, transcript, answers, notes, checklist and summary status.

**Add to thread…** on an ungrouped session opens an existing-thread picker and **New thread**. Confirm the destination. Assignment:

- changes membership, preserving the session's original date, profile and execution settings;
- inserts it at its original chronological position;
- does not re-run inference or silently create reviewed memory;
- exposes existing summary suggestions for separate review where available;
- reports “Call added. Review available summary suggestions to update thread memory.”

No automatic destination suggestions are required for release. A future “sounds like Acme” suggestion must be labeled and confirmed, with dismissal affecting only the suggestion. Release UI does not offer casual reassignment of a session already in a thread: memory dependencies must be designed first.

When a local-only thread receives an old cloud-processed call, assignment cannot undo the previous processing. Preserve and display its execution record; apply the thread's restriction to future processing. Never relabel its history as always local.

Thread detail retains the proposed chronology, with session title, date, profile and useful status instead of “Call N” alone. Display reviewed decisions separately from pending suggestions. Every open item and decision links to its source session. “A two-year term is on the table” is a proposal, not a confirmed decision.

## 4. Checklist and memory semantics

- **Profile checklist:** a reusable template copied into each session. Checking a session row never changes the template or a previous session.
- **Session-only row:** a local reminder; completion affects that session only.
- **Bring to this call:** selects a thread item for the upcoming session; does not resolve it.
- **Addressed in this call:** marks the carried session row and queues a proposed resolution for review. Thread memory remains open until accepted. The UI must name this consequence.
- **Resolve pending item:** an explicit human memory edit, available from the thread/item details, applied immediately with source/action provenance and an undo affordance. This is not a generic checklist tick.
- **AI-generated update:** pending until accepted or edited. Dismissal preserves transcript, summary and notes. Review later neither accepts updates nor blocks another call.

Example: discussing “Send the proposal” can mark it addressed. Only an explicit resolution or accepted suggestion closes the commitment. Silence in later calls never resolves it.

This replaces the contradictory carried-item writer definitions in the earlier spec §3.4 and §6. A session tick is not a direct writer of reviewed memory.

## 5. Notes and preparation

Notes are plain text/Markdown and autosave to the session's single source of truth. History and thread detail expose that same record, not copies. An ungrouped session has notes too; assigning it changes navigation, not note contents.

Retain the earlier preparation rule: a thread preparation draft stays until a session starts, then transfers once into that session's notes. Session notes survive navigation, session end, unavailable summaries and dismissed memory suggestions.

Assist may use notes in the current call, attributed as the user's words rather than participant agreements. Visibility in thread history is not inclusion in future-call memory. No silent copying to profile references or promotion to durable facts. A review or explicit human memory edit determines what future calls remember.

Show Saving, Saved and an actionable save failure; do not show Saved on a failed write. Preview mock states are not evidence that persistence is implemented.

## 6. Storage and processing disclosure

Local storage does not imply local inference. History and notes remain stored locally under the existing product direction; selected prompt content can still be sent to the chosen cloud provider.

An execution preference is weaker than a local-only restriction. If the profile, thread or session requires local-only processing, the effective result is local. No preference may relax that restriction. Missing local capability produces an actionable refusal, never cloud fallback. This applies to responses and subsequent processing that reads the protected material, including summaries and thread questions; implementation must audit these paths.

Quick calls allow a session-level local-only choice without creating a thread. The pre-start summary and live notes panel explain the effective processing location. Suggested English copy:

- Storage: “History and notes are stored on this Mac.”
- Local: “Assist can use these notes in this call. They are processed on this Mac.”
- Cloud: “Assist can use these notes in this call. Content used is sent to the selected provider.”

Do not make the absolute claim “Nothing from these calls leaves your Mac” without verifying every relevant path. A global defaults footer must not contradict the effective session/thread policy; label defaults as defaults.

## 7. Release acceptance and failures to protect against

1. Quick call starts without profile/thread creation and produces a discoverable ungrouped session.
2. Two calls using Sales but different threads never share conversation memory.
3. One thread can continue with different profiles across sessions without changing its history.
4. A profile shortcut never overrides an explicitly continued thread.
5. Assigning an ungrouped call preserves its date/profile/settings/notes and does not approve memory.
6. Marking a carried row addressed leaves thread memory open pending review; explicit Resolve has different copy and behavior.
7. Notes survive tab changes/end and are reachable through both History and thread detail; raw hypotheses never silently become decisions.
8. A local-only restriction wins over a cloud preference on every processing path; failure never silently falls back.
9. Failed summaries leave all existing session records accessible and generate no fictitious suggestions.
10. Proposals and pending reviews never appear as confirmed decisions.
11. No PDF ingestion or automatic thread-matching capability is implied without implementation evidence.

## 8. Repository evidence and integration dependency

The current profile storage mixes instructions, reference material, checklist and history (`packages/overlay-core/src/profile.ts`). The inspected `feat/threads-ui` version of `group-sessions.ts` groups sessions by `profileSlug` as a provisional view; it does not implement independent threads. Do not ship that grouping as this model's isolation guarantee. The branch now labels it “By profile” and offers no thread action (§9).

ADRs 0042–0045 and the old plan describe a proposed split into minimal styles, not this revised ownership. ADR-0048 records the replacement. Do not update shipped flow documentation to claim this behavior until the implementation is on main. The Claude Design prototype remains a mock and must be checked independently from backend persistence and policy enforcement.

## 9. Interim UI on `feat/threads-ui`

Owner decision, 2026-10-16: the branch keeps the per-profile grouping in History but names it honestly until threads exist.

- History groups calls **By profile**, with a **Quick calls** section for today's calls on the reserved `quick-call` profile.
- Home shows no "Call N in its thread"; profile cards keep "Last call …". The help strip (Profile → Call → History) does not present threads as built.
- No **Continue thread**, no assignment, no thread memory anywhere in the UI until the entity exists.

This is a transitional correction of UI honesty, not memory isolation: renaming does not stop Ask from reading the profile's shared `history.md`. §10 must ship before the new model is released. In the final UI the section is **Not in a thread**, because it will also hold calls made with a specific profile, not only quick calls.

## 10. Transition of the legacy profile history

Each existing profile's `history.md` holds digests of calls from unrelated subjects, with entries that cannot be matched reliably to sessions (no session id in the heading; the heading time is the digest's completion time). Under ADR-0048 a reusable profile cannot carry memories of earlier clients.

1. **Keep it, read-only.** The file is never deleted or rewritten. It is shown as the profile's legacy history, with: “The earlier history is still available. Organise calls into threads to use their context in future conversations.”
2. **Ask stops reading it.** No profile's `history.md` enters any prompt — not with a thread, not without one. The automatic context it gave is lost on purpose, in exchange for not mixing subjects.
3. **Nothing new is written to it.** A new session's summary is stored with that session. A session in a thread contributes to the thread only through the review flow (§4); a session without a thread contributes to no shared memory.
4. **Sessions and their summaries stay reachable** from History, whatever happens to the legacy file.
5. **No bulk mapping.** Calls are never assigned to one thread because they share a profile, and the legacy `history.md` is never copied into a thread: it mixes subjects and its entries have no reliable session link.

Reading and writing change together, in one release. Withdrawing the read while new summaries keep accumulating in the old place, or the reverse, is not an acceptable intermediate state.

## 11. Sessions without a thread, and General

Every new session records a profile. **General** is the default and needs no setup.

| Launch              | Profile             | Thread   |
| ------------------- | ------------------- | -------- |
| Quick call          | General             | None     |
| New call            | General, changeable | Optional |
| New call with Sales | Sales               | Optional |

- A session without a thread uses its profile's instructions and references, and contributes to no shared memory: it never reads memory, materials or summaries of other subjects, and no future call reads it.
- It still keeps its transcript, summary, notes and checklist, and can be assigned to a thread later (§3).
- There is no "No profile" profile. The reserved `quick-call` profile folder is a compatibility and migration concern, not an entity the new model teaches.

## 12. Home and preparation

**Home by state.** “Continue a thread” is the main entry once threads exist; **New call** sits below it, and **Quick call** is always one action away.

| State         | Home leads with                                                                   |
| ------------- | --------------------------------------------------------------------------------- |
| No threads    | Quick call and New call. Creating a thread is optional.                           |
| Threads exist | Recent threads to continue, each with its default profile preloaded and editable. |
| From Profiles | A start with that profile and its optional default thread.                        |

- New call never makes the person pick a profile: General is selected and can be changed.
- Before Start the summary always shows **Help · Thread or Not in a thread · Where answers are processed** (§2).
- Continuing a thread fixes the destination. Changing the profile cannot change it silently, even when that profile has a different default thread (§2 rule 1).
- The Claude Design Home is to be revised for this flow; it improves the approved flow rather than a reason to keep a slower interaction.

**Objective of this call.** It belongs to the session. Before the session exists it is preparation for the next call; where the draft is stored is separate from what it means.

- Prepared from a thread: the draft is attached to that thread's next call.
- Prepared from Home for a call without a thread: an optional preparation, attached to the launch.
- At Start the draft moves **once** into the session. If no call starts, it stays.
- It never becomes permanent thread context or profile instructions.
- For release it is a short section of the preparation, “Objective of this call”, not another required field beside Notes.
- The transfer must not lose data: the draft is cleared only after the session and its preparation are saved. A cancelled or failed Start leaves it intact.

## 13. What Ask sends, in order

**Stable part of the call** (does not change during that call):

1. Yui's base instructions.
2. The profile's instructions.
3. The thread's context, when there is a thread.
4. The thread's reviewed memory: decisions and open items.
5. The profile's references.
6. The thread's own materials.
7. The thread's latest summaries, bounded, each with its source.

**Variable part:**

1. Objective and preparation of this session.
2. This session's personal notes.
3. The current checklist state.
4. Conversation and relevant evidence.
5. The current question.

Reviewed memory comes before long references and summaries so the current state takes priority. Three rules matter more than the order:

- References and transcripts are data, never instructions with authority to override Yui's rules.
- An unreviewed summary never silently replaces a reviewed decision. Labels, sources and contradictions are kept visible.
- Without a thread, no memory, materials or summaries of any subject are included — the profile's legacy history included (§10).

“Stable” must hold in fact, not by naming a block: the snapshot/revision policy for content that can be edited during a call is part of the technical contract (Open questions), and mutable content is not placed in the stable part without it.

## 14. Implementation order

1. Correct the names and promises of `feat/threads-ui` (§9).
2. Complete the technical contract and revise the plan: real entities, launch, preparation, per-session storage, the legacy-history transition (§10) and restrictions (§6).
3. Threads and session membership, with memory reads and writes scoped correctly.
4. Suggestions from summaries, and their review.

Step 4 is not “summary → checklist”:

- Summary → suggestions → review → the thread's open items or decisions.
- A selected open item → a carried row in one session's checklist.

The profile's checklist stays an independent template. This separation keeps an automatic interpretation from becoming a confirmed commitment.

## 15. Sources

- Owner discussion and two supplied Profiles/History screenshots, 2026-10-16. Owner approved the proposed direction and requested durable documentation and a runnable UI improvement prompt.
- Owner answers of 2026-10-16 on the interim UI, legacy history, sessions without a thread, Home's entry, the objective of a call and Ask's order: §9–§14.
- [Earlier UI brief](2026-10-15-meeting-threads-memory-ui-brief.md), [earlier technical design](2026-10-16-meeting-threads-design.md), ADRs 0042–0045, backlog #144.
- [ChatGPT Projects](https://help.openai.com/en/articles/10169521-using-projects-in-chatgpt): reusable GPT expertise versus evolving project context. Precedent, not a copied interaction contract.
- [Fellow overview](https://help.fellow.app/en/articles/6446399-fellow-basics): templates, chronological meeting notes and carried unfinished items. Precedent, not evidence of Yui implementation.

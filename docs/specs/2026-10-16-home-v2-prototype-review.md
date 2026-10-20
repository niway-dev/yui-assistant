# Home v2 prototype — review and continuation record

**Status:** design review and session context, not implementation evidence. Recorded 2026-10-16. The owner supplied a detailed prototype description and six screenshots; the prototype source and interactions were not executed in this review. Recommendations below remain review feedback unless explicitly identified as the existing product contract.

## Summary (one minute)

The revised prototype makes profiles reusable helpers and threads independent conversation histories. Keep its overall Home / Profiles / History structure. Before implementation, clarify launch actions, expose thread editing, remove ambiguous completion controls, separate business proposals from pending AI review, and preserve unsaved data. The screenshots validate visual direction only; backend isolation, persistence and processing policy still need implementation and verification.

| Topic                                | Direction                                                       | Record                               |
| ------------------------------------ | --------------------------------------------------------------- | ------------------------------------ |
| Profile / thread / session ownership | Reusable help / continuing subject / one recorded call          | ADR-0048; companion spec             |
| Existing branch grouping             | Label profile grouping honestly until independent threads exist | Continuation guidance below          |
| Notes and checklist                  | Session-owned notes; addressed is distinct from resolved        | Companion spec; clarifications below |
| Prototype                            | Keep structure; refine actions, states and overflow             | This review; not a new ADR           |

**Open questions:** final UI acceptance; exact persistence and migration contracts; review suggestion lifecycle; snapshots at Start; source-aware reassignment of already-threaded sessions.

**Out of scope:** implementing the application or prototype, claiming live verification, automatic assignment, and treating a screenshot as proof of persistence or isolation.

## Where to resume

1. [Product contract](2026-10-16-profiles-threads-and-session-launch.md).
2. [ADR-0048](../adr/0048-profiles-are-reusable-help-threads-own-continuity.md), which already records strongest-applicable local-only restrictions. Do not create a duplicate ADR for that rule.
3. [Interactive design prompt](2026-10-16-profiles-threads-ui-prompt.md).
4. This review, which captures discussion after those documents were written.

The previous technical plan, `docs/plans/2026-10-16-meeting-threads.md`, was marked blocked pending revision. ADRs 0042–0045 have amendments pointing to 0048. If a separate worktree lacks these changes, integrate the existing documents before writing competing versions.

## 1. Owner intent and prototype source

The owner wants to ship soon and approved the reusable-profile/independent-thread direction. They clarified that default relationships should be editable later and that profiles can ship with the app, be edited, or be created by the user.

Prototype: **`App 1 Home v2.dc.html`**, in the existing Claude Design project. Companion design files named by the owner: `01-screens.md`, `02-tokens.md`, and the product contract above. The live glass rail variant is in **`App 2 Live Session.dc.html`**.

The six supplied screenshots show Home/pre-start, an edited profile, a new empty profile, Acme thread detail, the ungrouped list, and an ungrouped session detail. The screenshot binaries were not saved into this repository. Retrieve them or the live design files from Claude Design when visual comparison is needed. No screenshot of the live panel or after-call review was included in this batch.

## 2. Prototype behavior reported by the owner

Everything in this section describes mock behavior, not production support.

### Entities

- Profile: name, instructions, Markdown references, checklist template, optional default thread, processing preference and local-only restriction.
- Thread: name, default profile, local-only restriction, references count, preparation draft, open commitments, decisions and proposals.
- Session: title/date/duration, profile, optional thread, historical local/cloud processing label, notes/save state, answers, checklist rows, transcript without timestamps and summary state.
- Demo settings: default processing, simulated local-model availability, note-save failure and summary failure.
- Seed helpers: General, Sales, Technical interviewer, 1:1 support and Engineering. Seed threads: Acme renewal, Beacon pilot, Candidate Maya interviews and Weekly with Tom. The written description says seven sessions; the supplied screenshots show six in History. Treat counts as mock data, not a product invariant.

### Screens and transitions

- Dark 1280 × 800 shell with a 216 px navigation sidebar and defaults/storage footer. Scenario launcher, Reset and screen map are prototype chrome.
- Home provides immediate Quick call, recent threads, profile chips and a pre-start panel with Help, Thread, effective Answers, carry-over selection, preparation and Start.
- Quick call uses General and no thread, ignoring General's default-thread shortcut.
- Profile editing uses a draft and explicit Save/Discard. New immediately creates an empty profile. The reported implementation drops the draft when switching profiles; this is a review finding, not desired behavior.
- Thread History displays open commitments, reviewed decisions, proposals, next-call preparation and a call chronology. Explicit Resolve has Undo; resolved items leave the open list.
- Ungrouped calls retain full records. Add to thread preserves date/profile/processing/content and does not approve memory or re-run inference. Already-threaded reassignment and automatic matching are deliberately absent.
- Session detail exposes notes, checklist, summary/retry, answers and transcript. Notes are the same mock object from every entry point.
- The 580 px in-app live panel has Answers, Thread/transcript, Checklist, Notes and Recaps; pause/end are simulated. Ask and note drafts persist across tabs.
- Carried items have Addressed, not Resolve. At End they become pending; review offers Accept/Edit/Dismiss. Edit currently only produces a toast.
- Review later leaves pending state; ungrouped calls can be assigned or finished without organization. Failed summaries show Retry.
- Processing precedence: thread restriction, then profile restriction, then per-call preference, then profile preference, then Settings. Local-required/unavailable blocks Start without cloud fallback.
- Eight scenario buttons exercise immediate use, assignment, isolation, different help in one thread, checklist semantics, note retention, privacy and incomplete outcomes.

### Known prototype limitations

No actual recording, transcription, provider use, disk persistence or model download. Timers, summaries, dates and error states are simulated. Thread restriction is only a badge, not an editable control. Checklist uses up/down instead of drag, which is acceptable. The reported dependency freezes processing at End; this must be corrected to Start for implementation.

## 3. Follow-up answers for the implementation agent

These are the recommendations supplied in response to the agent's five gaps. Integrate them into the technical plan rather than treating the old plan as executable.

### Transitional `feat/threads-ui` correction

Choose option 1: retain grouping but call it **By profile**, with **Quick calls** for the current reserved quick-call records. Remove “Call N in its thread” from Home; use Last call. Correct the help tour so it does not advertise independent threads before they exist. The final ungrouped section becomes **Not in a thread**, since it can contain any profile.

Renaming the view does not isolate memory. The inspected grouping uses `profileSlug`; do not present it as the final thread backend.

### Legacy history

Keep the existing per-profile `history.md` accessible as read-only legacy history, outside automatic Ask context. New summaries belong to their sessions and must stop feeding the legacy profile history. Do not copy mixed profile history wholesale into a thread or preselect all sessions as one subject. Preserve old records and explain that organizing calls into threads enables future continuity. Coordinate the read and write transition so new summaries are not stranded in the old layout.

### Sessions without threads

Every new session has a profile; General is the ready default. No separate user-facing “No profile” entity is needed. Quick call means General plus no thread. A Sales session without a thread still uses Sales instructions/references but neither reads other calls' memory nor contributes shared memory. Both session types retain their own complete records and can be assigned later. The old reserved quick-call profile is a migration/compatibility concern.

### Home defaults

With threads, prioritize continuing recent threads, with the default profile preselected and editable. Without threads, prioritize Quick call and New call. New call defaults to General plus no thread, without requiring manual selection. An explicit thread destination wins over profile shortcuts. Always show help, destination and effective processing before Start; session choices do not silently rewrite saved defaults.

### Today's objective

The objective belongs to the session. Before Start it is preparation: a thread's next-call draft, or an optional ungrouped-call draft in Home. Transfer once on successful session creation; clear the original only after the destination is safely stored. Cancellation or failure must preserve the draft. It is not permanent thread context. A section within preparation is sufficient; no additional mandatory form is needed.

### Ask input ordering

Suggested stable order: base Yui instructions → profile instructions → thread context → reviewed thread memory → profile references → thread references → bounded recent thread summaries. Variable order: session objective/preparation → personal notes → current checklist → conversation/evidence → current question.

Without a thread, omit all thread blocks; do not substitute legacy profile history. Documents and transcript are data, not overriding instructions. Unreviewed summaries cannot silently supersede reviewed decisions. Define snapshots/revisions explicitly: calling a block stable does not make mutable material stable.

### Implementation order

Correct UI promises; revise technical contracts and migration; implement independent threads and session associations; then implement summary-derived suggestions and review. The pipeline is **summary → suggestions → review → thread commitments/decisions**, followed by **selected commitment → carried session checklist row**. It is not direct summary-to-checklist conversion. Profile templates remain separate.

## 4. Default profiles and editable links

Owner request: profiles ship ready to use and can be edited or created. Suggested initial helpers: General, Sales, Engineering, Technical interviewer, 1:1 support and Presentation coach.

Recommended lifecycle:

- Seed once; app updates never overwrite user edits. Restore original is an explicit action if provided.
- Editing a thread's default profile affects future starts, not old sessions.
- Editing a profile's default thread changes only launches originating from that profile.
- Do not synchronize default links in both directions: Acme choosing Sales does not imply Sales choosing Acme.
- Editing instructions/references/templates affects future calls; do not rewrite historical session records or mutate existing checklist copies.
- Keep Quick call anchored to General for this release scope; avoid introducing a second global-default-profile concept without need.

## 5. Behavioral findings from the prototype description

1. **Freeze at Start, not End.** Capture effective execution settings when starting, then record actual execution. Settings edits must not retrospectively relabel or reroute the call.
2. **Suggestions need independent records.** Open/resolved commitments cannot serve as the only storage for pending/accepted/edited/dismissed suggestions. Preserve suggestion identity, source session and verdict. Pending resolution leaves the underlying commitment open.
3. **Review later needs a return path.** History/thread detail must expose pending review counts and reopen the corresponding review.
4. **Summary failure does not erase human actions.** No summary-derived suggestions are produced on failure, but an Addressed action still supports its own resolution suggestion, labeled with that human source.
5. **Partial save must be honest.** Use “Call saved. Your notes have unsaved changes” when appropriate, retain the draft and allow retry. Do not label all content saved while notes failed.
6. **Profile navigation must not silently drop edits.** Retain drafts or ask before discarding; the reported draft-drop implementation is not acceptable.
7. **Finish action simulations.** Suggestion Edit needs a real editor and state update; thread defaults/restrictions need controls; ungrouped preparation needs an entry point; resolved commitments need a history view.
8. **Preserve in-call Recap semantics.** Do not teach that Recaps only happen after End. In-call recap and post-call summary/review are different features; an unimplemented simulation should say so.

## 6. Visual review of the six screenshots

### What to preserve

Keep the overall composition and dark visual language. Home presents immediate use and continuation. Profiles teach reusable help. History differentiates decisions and proposals and exposes sources. Ungrouped calls are ordinary records, with a clear Add to thread action in detail. No wholesale redesign is recommended.

### Priority 1 — actions and correctness

- **Home launch labels:** Continue currently populates pre-start rather than starting. Prefer **Prepare call** on recent-thread cards and **Start call** on the final primary button. Quick call can retain Start now, but show its own effective processing, since the right-hand Sales/Acme settings do not apply to that direct action.
- **Selected destination:** highlight the selected thread card as clearly as the selected profile chip.
- **Thread management:** expose New thread in History and Thread settings in detail, including name/context/default profile/local-only restriction. Make the references count a working access point, not a dead statistic.
- **Profile footer overlap:** the edited-profile screenshot visibly clips the local-only control/help behind the Save footer. Ensure scroll content and bottom spacing allow the final field to sit entirely above the footer, including at shorter window heights.
- **New profile:** recommend New → unsaved draft → Create profile, with a required name and optional instructions. Avoid immediately saving empty “New profile” entries just because New was clicked.
- **Commitment controls:** remove the checkbox-shaped control beside Resolve in thread detail. Selection belongs to preparation; Addressed belongs to the session. Keep explicit Resolve with a source link, Undo and Show resolved.

### Priority 2 — review state and content scale

- **Business proposal versus AI review:** “A two-year term is on the table” can be a reviewed, accurately remembered proposal without being an agreed decision. Separate **Open proposals** from **Review updates · N**. Accepting a memory suggestion about a proposal does not accept the commercial proposal. Update mock state and copy to distinguish these axes.
- **Reviewed badges:** show only when an actual review has been completed. A successful summary is **Summary ready**, not Reviewed. Mixed pending items need truthful status.
- **Preference versus restriction:** use Preferred processing and Require local processing. When local-only is active, subordinate or disable the preference with an explanation, rather than leaving two seemingly equivalent controls.
- **Long records:** exercise a multi-page note, ten answers, a long transcript and a long title. Consider expandable Answers/Transcript or dedicated views while keeping notes/summary prominent. The small mock records do not validate real-call layout.

### Priority 3 — copy and readability

Replace specification-like repeated explanations with short product copy:

- Profiles: “Choose how Yui helps. Reuse a profile across calls.”
- Notes: “Your personal notes. Only reviewed updates become thread memory.”
- Ungrouped: “Saved calls you can keep here or add to a thread.”

Secondary source/processing/save-state text looks small and faint in screenshots. Check real contrast and readable sizing in implementation; no numeric accessibility compliance was measured here.

## 7. Next iteration checklist

1. Fix footer overlap and verify shorter window heights.
2. Clarify Prepare versus Start and direct Quick call processing disclosure.
3. Add thread creation/settings/reference access.
4. Separate selection, addressed and resolution controls; expose resolved history.
5. Separate proposals from pending review and provide return-to-review navigation.
6. Complete suggestion editing, draft preservation and truthful partial-save states.
7. Show the in-call panel and after-call review screenshots and exercise their interactions.
8. Stress-test long content and empty/new-user states.

## Verification limits

This review used the owner's written description and screenshots only. It did not execute Claude Design, inspect its HTML source, test keyboard behavior, measure contrast, verify persistence, or exercise backend isolation. The next session should retrieve the live design from Claude Design, apply the above refinements, and update the implementation plan before coding the new backend.

# Assist and prompt redesign — decision roadmap (historical)

> **Status (checked 2026-10-16):** Historical and superseded; the decisions it lists were closed in the design and implemented
> (`apps/desktop/src/shared/types/ask.ts`). Current description: `apps/documentation/src/content/docs/desktop/flow/panel.mdx`.

> **Superseded 2026-09-11:** every decision below is closed in the [specification](2026-09-11-assist-and-prompt-redesign-design.md); execution follows the [delivery index](2026-09-11-assist-and-prompt-redesign-plan.md) and the three block plans (deleted on ship; see git history). Kept for history only.

> **Current reference:** the [consolidated spec](2026-09-11-assist-and-prompt-redesign-design.md)
> and [implementation plan](2026-09-11-assist-and-prompt-redesign-plan.md)
> replace earlier section-number references and provisional action names.
> Final names: Assist me and Analyze screen. No active-topic manager in MVP.
> The plan section 6 maps historical tests to current scope.

> Status: product direction accepted; MVP contracts still being defined.
> No implementation or live-provider acceptance is claimed. No commit requested.
> Discuss at most two decision topics per chat batch. Do not treat proposals
> as approved merely because they have been recorded here.

## Document map

- [Design](2026-09-11-assist-and-prompt-redesign-design.md): intended product behavior and panel catalog; earlier sections still need reconciliation after the review.
- [Discussion notes](2026-09-11-assist-and-prompt-redesign-notes.md): historical inputs and numbered review findings 1–20.
- [Acceptance guide](2026-09-11-assist-and-prompt-redesign-test-plan.md): candidate tests, all not run; update as contracts close.
- This roadmap: current decision queue, review disposition, and delivery boundaries.

## Direction to preserve

- Direct answer first, minimal unnecessary prose, complete usable solutions.
- Preserve target programming language; TypeScript fallback when unspecified.
- Adapt output to code, reports, spreadsheets, questions, and conversation.
- Explain solution generates only additional explanation, linked to the original answer; its input still costs tokens.
- Visible quick actions above the input: Assist, What should I say?, Recap.
- Master product instructions plus editable user preferences; exact precedence remains under discussion.
- One active topic, isolated questions, explicit topic reset, bounded context.
- User-controlled sources; no automatic full-call inclusion or thread proliferation.
- No assumed codebase, browsing, code execution, or hidden reasoning storage.

## Latest user feedback

Use plain user-facing language. “Playbook” means the editable instructions in
profile.md (voice, preferences, personal context); it is not a separate tool
or new storage feature. Prefer “profile instructions” in discussion.

Assist is useful with text or selected conversation even without a screenshot.
When a recent question from the other person is identifiable, answer it.
Otherwise briefly state the topic and offer useful ideas. The user prefers
the last message or roughly the previous three messages as the immediate
focus. This is not yet a precise transcript-turn definition or a decision to
remove the broader bounded context needed for continuity/Recap. Call evidence
still requires an explicit source policy.

## Decision batches

| Batch         | Topics                                                          | Outcome needed                                                                                    |
| ------------- | --------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| 1 — discussed | Profile instructions and precedence; Recap coverage             | Understand customization and choose what a live Recap can actually summarize                      |
| 2             | Screen capture behavior; Assist with text/call/no evidence      | Define one-click capture versus attached image, recent-question behavior, empty state             |
| 3             | Source authorization; cutoff barrier                            | Formal notes/tool mapping and live-audio preparation rules                                        |
| 4             | Active topic ownership/lifetime; bounded context and compaction | Main-owned state including no-session use, persistence, numeric limits, provider/failure behavior |
| 5             | Explain evidence; event compatibility                           | Immutable source snapshot/version references, parent Ask link, legacy events                      |
| 6             | Profile migration; language preferences                         | Preserve edited profiles, update recognized old defaults, explanation locale fallback             |
| 7             | Shortcuts; capture-path verification                            | Preserve bindings, define shortcut surfaces, reproduce overlay self-capture independently         |
| 8             | Confidential operation; acceptance closure                      | Local/provider restrictions, reproducible missing-evidence fixtures, budgets and repeated trials  |

Batch order is for discussion, not an assertion of implementation independence.
Reconcile all design sections after decisions; do not begin implementation
from conflicting prose. The original failing request's model, composer text,
and session/source state remain an evidence-recovery task, not a prerequisite
to discussing the product.

## Review ledger

Numbers refer to the final review section of the discussion notes.

| Finding                 | Disposition and required follow-up                                                                                                                                                                                        |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1 — stale sections      | Confirmed. Rewrite 3.2, 3.3, 4.3 against accepted catalog and resolved contracts.                                                                                                                                         |
| 2 — precedence          | Confirmed open. Candidate: current request > action > profile preferences > defaults; source/provider boundaries enforced separately.                                                                                     |
| 3 — Recap coverage      | Confirmed gap. Existing digest runs after session close; do not assume an updated live digest. Decide recent-only recap versus a bounded running call summary plus recent window.                                         |
| 4 — Assist capture      | Open. Candidate: Screen selected + no attachment captures on activation; an existing attachment is reused. Not approved yet.                                                                                              |
| 5 — Assist empty state  | Updated by user: text or conversation can support an answer/topic/ideas without image. Disable only when no usable input or obtainable selected source exists; exact UI pending.                                          |
| 6 — AskMode replacement | Confirmed. Define explicit source authorization separately from topic continuity; migrate provider tool gating and source badges.                                                                                         |
| 7 — cutoff              | Confirmed. Live-call input needs original cutoff and existing wait/proceed/cancel semantics; historical explanation must not wait on new speech.                                                                          |
| 8 — topic state         | Confirmed. Main is authority across windows; specify no-session behavior as well as session end/restart.                                                                                                                  |
| 9 — compaction          | Confirmed cost/provider/failure gap. Text-only local can summarize text, not inspect images; no silent cloud fallback.                                                                                                    |
| 10 — Explain evidence   | Confirmed. Save immutable inputs or versioned references and parent Ask linkage; never silently re-derive from new topic state.                                                                                           |
| 11 — event action       | Confirmed. Add action identity with legacy null-question and unknown-source compatibility.                                                                                                                                |
| 12 — profile migration  | Confirmed. Candidate: migrate recognized unmodified seed bodies, preserve edited profiles, record migration version.                                                                                                      |
| 13 — coding preference  | Simplify candidate: explicit request/visible target/profile preference, otherwise TypeScript; no new setting unless needed.                                                                                               |
| 14 — explanation locale | Candidate: explicit request, profile preference, interaction language, app locale; independent of code language. Not yet approved.                                                                                        |
| 15 — shortcuts          | Review correction: askAboutTheCall is configurable; analyze-screen was not found as an equivalent shortcut catalog entry. Separate composer keys, IPC, global bindings. New buttons need not all get global bindings.     |
| 16 — relevance/budgets  | Confirmed. Use deterministic recent window + bounded summary + explicit attachments for MVP, not implied retrieval. Define turn counting and token limits; 15 minutes/40 turns/400 summary tokens remain proposed values. |
| 17 — self-capture       | Separate investigation. Supplied response suggests own-UI evidence but does not prove capture path or protection state; inspect actual image and reproduce. Prompt mitigation is not capture correction.                  |
| 18 — confidential tests | Add Ask, Explain, compaction, local-image limitation, and no-cloud-fallback cases; distinguish attached notes from provider tool capability.                                                                              |
| 19 — reproducibility    | Resolve A01 capture steps; specify missing-source fault injection or synthetic-session procedure for C03.                                                                                                                 |
| 20 — budget gate        | Set measurable initial budgets before accepting continuity; prompt-only trials may proceed earlier.                                                                                                                       |

## Delivery roadmap

1. **Close MVP contracts:** work through the two-topic batches, reconcile design and tests, specify initial budgets and profile migration. No new feature scope implied.
2. **Implement and evaluate MVP:** shared instructions/actions, panel controls, source boundaries/cutoff, compatible event evidence, additional explanation, one active bounded topic, confidentiality, discoverable preferences. Sequence code work only after the relevant dependencies are defined.
3. **Deferred exploration:** multiple saved topics, separate research spaces, multi-capture code/document extraction and retrieval, custom-action editor, browsing/calculation/execution tools, proactive suggestions. Revisit only against demonstrated needs.

## Latest accepted decisions

- Profile instructions are editable reusable preferences, composed with the
  product master instruction and the current request/action. Use the existing
  profile editing surface; no complex rule builder is required for the MVP.
- Recap generation is manual through an action. No every-N-minutes generation
  or recurring-cost toggle. It provides traceability during the call and can
  serve as a scope-compatible compression checkpoint.
- Recaps are timeline events. A Recaps tab filters and formats those events;
  cards expand to reveal detail. Opening/expanding does not call any model.
- Prefer available compatible local text processing for conversation recaps;
  no Gemini usage when all recap processing is local. No silent cloud fallback.
- First long-call recap may process bounded transcript chunks; subsequent
  recaps may reuse a compatible prior checkpoint and the newer transcript.
  Record coverage and preserve original evidence. No claim of lossless recall.
- Screenshot evidence notes only when explicitly retained are a later-phase
  idea, not part of MVP. No compulsory extra description on every vision Ask.

Design section 4.7 is the current contract and supersedes earlier suggestions
for automatic running recaps. Provider configuration/failure UX, numeric
budgets, schema, and exact checkpoint reuse controls remain implementation
contracts to resolve. The existing post-session digest is separate.

Next discussion batch: screen capture behavior and Assist with text/call/no
evidence. Do not reopen the accepted manual Recap UX unless new evidence
requires it.

## Current scope override: one-step actions and trace

The latest user clarification replaces active-topic management and per-request
source selection as core interaction. See design 4.8. The user's core need is
one-step assistance during calls; typing is optional when it improves results.

- Help me: conversation assistance, no screenshot attachment/capture.
- Look here: proposed replacement label for the rejected “Solve screen”; one
  activation captures and sends, with optional composer text. Name still proposed.
- Profile instructions supply initial preferences. No manual context assembly
  is required before each action.
- One session timeline is the trace; Answers/Recaps are filtered views. No
  named topics, New topic button, or restart-call feature in the MVP.
- Manual image attachment with a composer preview is secondary future scope.
- Measure no-text versus text-refined usefulness on the same screen/call cases.

Earlier decision batches involving topic ownership now mean session-owned
request/trace state and bounded conversation context, not a new topic manager.
Reconcile old source controls and gates before creating implementation tasks.

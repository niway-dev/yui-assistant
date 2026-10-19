# Meeting threads and memory — interactive UI brief

> **Revised direction (2026-10-16):** use [the profiles/threads launch specification](2026-10-16-profiles-threads-and-session-launch.md) and [interactive UI prompt](2026-10-16-profiles-threads-ui-prompt.md) for the next prototype. They replace minimal styles with reusable profiles and define ungrouped calls, assignment, notes and explicit resolution. This earlier brief remains a historical design record.

> **Status (checked 2026-10-16): the thread, style and memory parts are not built.** The design
> that follows from this brief is `2026-10-16-meeting-threads-design.md` (ADR-0042 to ADR-0045,
> proposed; plan in `docs/plans/2026-10-16-meeting-threads.md`). Only the three-stage onboarding
> of section 11 shipped: access, ready, conversation
> (`apps/desktop/src/renderer/src/features/onboarding/setup-wizard.tsx`; the [archived
> "First-run setup wizard" entry](https://github.com/csdev19/invisible-assistant/blob/f1b179aa46f89f0cd79d9130a8aebabaea537553/docs/progress.md#first-run-setup-wizard-2026-10-07-niw2-81)), without managed access, threads, styles or the sample workspace.

**Status:** Proposed product flow for a clickable prototype. Not an approved implementation specification or an implemented architecture.

## Summary (one minute)

Yui should help a person resume an ongoing conversation without reconstructing its history. Replace History's emphasis on session timestamps and summary status with meeting threads: a place to prepare, review personal notes, follow unresolved items, start a call, and revisit the decisions behind the current state.

Assistant instructions describe **how Yui should help**. A meeting thread determines **which conversations share memory**. A session records **one call**. Changing assistant instructions must not move or erase conversation history.

| Proposed decision                                                             | Why                                                                       | ADR relationship                                                  |
| ----------------------------------------------------------------------------- | ------------------------------------------------------------------------- | ----------------------------------------------------------------- |
| Separate assistant instructions from meeting threads                          | Reusable response styles must not mix unrelated meeting histories         | New decision needed before implementation                         |
| Organize the prototype around recurring meeting threads                       | The owner's concrete pain is daily calls and fortnightly product meetings | New decision needed before implementation                         |
| Show preparation, open items, notes, and meeting history together             | Stored conversations should support the next conversation                 | None yet                                                          |
| Keep memory editable and linked to its source                                 | Generated interpretations need to be inspectable and correctable          | New decision needed before implementation                         |
| Preserve unfinished items across successive calls                             | Silence in a later meeting does not mean an item is resolved              | New decision needed before implementation                         |
| Use one product experience for own-key and managed AI                         | Nontechnical users should not need provider setup                         | Commercial hypothesis; no billing design approved                 |
| Introduce three onboarding stages: access, readiness, first use               | Reduce mandatory decisions rather than merely hide eight screens          | Proposed flow; managed access depends on an unimplemented service |
| Ask about setup preference separately from intended use                       | A developer can want managed AI; a business user can use an existing key  | None yet                                                          |
| Reuse OS microphone and primary-display defaults, with visible change actions | Most users should not need device configuration to start                  | Preserve ADR-0018 settings ownership                              |

### Open questions and prototype assumptions

1. **Thread scope:** assume one recurring meeting per thread. Project-wide shared memory is not included.
2. **Old sessions:** allow manual multi-selection and assignment to a thread. Never infer membership silently.
3. **Memory updates:** AI suggests changes; people can review, edit, dismiss, and resolve them. The exact automation policy remains open.
4. **Personal notes:** persist with the session; clearly indicate when Assist uses them. Do not silently promote raw notes into durable facts.
5. **Managed AI:** assume managed inference with local history, not automatic cloud synchronization.
6. **Naming:** use “Meetings” for the main destination and “Assistant styles” for reusable instructions in this prototype. Validate these labels with the owner.

### Out of scope

Production implementation, storage and IPC schemas, billing enforcement, final prices or credit allowances, calendar integrations, team collaboration, cross-thread retrieval, project-level shared memory, and automatic migration of existing profile history.

## 1. Assignment to the UI builder

Create a **clickable desktop prototype**, not a collection of disconnected mockups. Use deterministic mock data and local prototype state. No model calls, API keys, billing, microphone capture, or actual recording are needed.

The owner must be able to complete the primary scenario end to end, navigate backward, inspect sources, and reset the demo. Include a small “Prototype scenarios” menu for empty, failed-summary, and interrupted-call states. Label simulated actions and data clearly.

Use the existing Yui desktop visual language: dark shell, quiet purple accents, compact sidebar, readable typography, restrained status labels. Improve content hierarchy rather than reproduce the current timestamp-heavy History list. Use a main desktop viewport around 1280 × 800 and a separate compact in-call panel around 580 px wide. Keep essential actions accessible at smaller heights through scrolling.

Do not treat this brief as authorization to change production code. Prefer an isolated prototype artifact or the design tool's interactive prototype environment. If generating code in this repository, confirm the prototype location and implementation scope with the owner first.

### Deliverables

- A navigable prototype containing screens S1–S9 below.
- An onboarding entry containing O1–O3 in section 11, connected to the same thread and session screens.
- A visible starting point for each walkthrough in section 6.
- Working mock interactions: creation, selection, editing, completion, navigation, and simulated session end.
- A short screen map and a list of intentionally simulated capabilities.
- English UI copy in the initial prototype; production localization remains required.

## 2. Product model explained through the UI

| Concept         | Purpose                                                  | Example                                                    |
| --------------- | -------------------------------------------------------- | ---------------------------------------------------------- |
| Assistant style | Instructions and response preferences                    | Developer: highlight architecture and technical trade-offs |
| Meeting thread  | Related calls with a shared, inspectable memory          | Atlas daily                                                |
| Session         | One occurrence, with its own notes and record            | Thursday daily — release readiness                         |
| Open item       | Work or a question that remains unresolved               | Confirm the release date                                   |
| Decision        | An outcome with a source and a current status            | Keep the initial release invite-only                       |
| Personal note   | Something the user wrote; not necessarily an agreed fact | Ask whether onboarding can be shorter                      |

A thread has a default assistant style. Starting its next call should not require choosing that style again. Show the active style as a secondary, editable setting rather than the main organizing concept.

**Important boundary:** “Atlas daily” and “Atlas product review” may use the same Developer style, but their memories stay separate in this prototype.

## 3. Information architecture and flow map

```text
Home
  → Continue a meeting thread → Thread overview
  → Quick call → Live call without thread memory
  → New meeting thread → Thread overview

Meetings
  → Threads → Thread overview
                ├─ Prepare / current memory
                ├─ Meeting history → Session detail → Source excerpt
                ├─ Edit assistant style
                ├─ Ask about this thread → Answer with sources
                └─ Start next call → Live panel
                                    → End call → Review
                                                → Updated thread overview
  → All calls → Select calls → Assign to thread

Settings
  → Assistant styles
  → AI access: own key / local model / managed plan concept
```

Home is a launch point. Meetings is the full library. Both open the same thread overview; do not build two competing versions of thread memory.

## 4. Shared mock story

All names, dates, quotes, and outcomes below are illustrative prototype data.

### Thread A: Atlas daily

- Default style: Developer.
- Monday, October 12: staging access is missing. Ana will request it.
- Tuesday, October 13: the meeting discusses onboarding. The staging-access item is not mentioned and stays open.
- Wednesday, October 14: Ana confirms access is available. The access item is resolved, with Wednesday's source. Release date remains open.
- Thursday, October 15: the user prepares, writes a note, starts a call, and confirms a Friday release subject to a smoke test.

### Thread B: Atlas product review

- Default style: Product partner.
- Meets every two weeks; no scheduling integration is implied.
- October 1: agreed to simplify onboarding; permissions review is still open.
- September 17: agreed that the initial release stays invite-only.
- Personal preparation note: “Ask if we can reduce the first onboarding step.”

### Existing ungrouped calls

Use three calls formerly labeled “meeting” or “interview”, with dates and short excerpts. They can be selected and assigned manually. A reused style is not evidence that calls belong to the same thread.

## 5. Screens and interaction requirements

### S1 — Home: resume work

**Question answered:** What conversation am I preparing for?

Show recent thread cards with name, last meeting date, one meaningful context line, and open-item count. Include “Quick call” and “New meeting thread”. Keep audio and answer-location readiness in a compact secondary area.

Example card:

```text
Atlas daily
Last meeting: yesterday
Staging access is ready. Release date still needs confirmation.
2 open items
[Prepare]
```

Clicking a card opens S3. Quick call opens S5 without prior memory. Avoid presenting raw call count as the card's principal value.

### S2 — Meetings library

**Question answered:** Where is the conversation or call I need?

Provide “Threads” and “All calls” views. Threads show context previews. All calls shows meaningful session titles, thread membership, dates, and secondary summary status. Search works against the mock names and titles.

In All calls, multi-select three ungrouped sessions and choose “Add to thread”. Open S8. Keep failed-summary recovery available without making error administration dominate the screen.

Empty state: explain the benefit of a thread with a concrete example and offer “Create a meeting thread” or “Browse existing calls”.

### S3 — Thread overview and preparation

**Question answered:** Where did we leave off, and what do I need today?

Header: thread name, last call date, default assistant style, “Start next call”.

Content hierarchy:

1. **Where we left off:** a short, sourced summary of the recent state.
2. **Open items:** unresolved items, origin dates, owners when known, and explicit completion controls.
3. **My preparation notes:** editable notes for the next call, with saved state.
4. **Decisions and references:** important current decisions, each with a source link.
5. **Past meetings:** meaningful titles and dated entries linking to S4.

Use explicit “Bring to this call” selection for suggested historical items. Selection and completion must be separate controls: selecting an item is not marking it done.

Source links open the session and relevant excerpt. An item from Monday must remain visible after Tuesday's unrelated discussion. Resolved items stay inspectable behind a “Show resolved” control.

Preparation notes transfer into the upcoming session when it starts. If no call is started, the draft stays with the thread. This is a prototype assumption requiring a persistence decision before implementation.

Provide “Ask about this thread”, opening S9. State the scope next to the input: “Uses meetings in Atlas daily”.

### S4 — Session detail

**Question answered:** What happened in this specific call?

Show title, thread, date, summary, personal notes, and transcript. Personal notes must remain visually distinct from statements attributed to participants.

Source navigation should reveal a highlighted excerpt with its date and speaker when available. Use timestamps only when the underlying mock source has them. Never fabricate timestamp precision for untimed notes.

Allow renaming a session and assigning an ungrouped session to a thread. Return navigation preserves the originating thread and selected section.

Failure state: “Summary unavailable” with Retry, while notes and transcript remain readable. Pending state: show actual generation status, not a finished summary placeholder.

### S5 — Live call panel

**Question answered:** How can Yui help me now without making me leave the call?

Display thread name and active assistant style. Prototype access to Assist, Checklist, and Notes; preserve awareness that the existing app also has thread and recap surfaces. Do not imply that this brief approves their removal.

Checklist contains selected carried items and session-specific additions. Each carried item can reveal its original meeting. Completing an item in the live panel records a proposed thread update for S6; the prototype must make that transition understandable.

Notes is a plain text area with “Saving…” / “Saved” feedback and visible copy: “Assist can use these notes in this call.” Preserve text across tab changes. Demonstrate a mock answer that uses a note, explicitly attributing it to the user's notes.

The UI must let the person switch between writing and asking without losing either draft. Thread memory is available as a compact reference, not an unavoidable wall of text.

“End call” opens S6. For demo purposes, simulate a short conversation and summary generation. Do not request microphone or screen permissions.

### S6 — After-call review

**Question answered:** What should the next conversation remember?

Show the completed session record, followed by a separate “Suggested memory updates” area:

- New decision: Friday release, conditional on a successful smoke test.
- Proposed completion: confirm release date.
- New open item: run the smoke test.

Each suggestion exposes its source and offers accept, edit, or dismiss. Preserve conditional language. Accepting a release decision must not erase its smoke-test condition.

Personal notes remain part of the saved session even when a memory suggestion is dismissed. Dismissal is not deletion of the transcript or the user's notes.

Offer “Review later” as well as “Save updates”. Review later keeps suggestions pending; it does not silently accept them or block the next call. Saving returns to S3 with an updated overview and the new session in history.

Failed summary: keep the session and notes accessible, show Retry, and do not generate imaginary suggestions. Interrupted call: show that its record may be incomplete.

### S7 — Create a thread and choose instructions

**Question answered:** Which conversation will these calls continue?

Required field: thread name. Optional description. Default assistant style is preselected, with a brief preview of its instructions.

Examples: “Atlas daily”, “Product review”, “Weekly with Ana”. Explain that related meetings share memory within this thread.

Allow viewing or editing the style in a secondary panel. Demonstrate two styles using the same example question: a Developer style emphasizes architecture; a Finance style emphasizes cost implications. Label these as illustrative behavior, not a guarantee of model accuracy.

Creating a thread opens its empty S3 state. No tags, schedule, provider selection, or project hierarchy is required to finish creation.

### S8 — Organize existing calls

**Question answered:** How can I make my existing history useful?

Show selected sessions, choose an existing thread or create one, and confirm assignment. Include a preview of membership changes and a reversible mock action.

After assignment, the calls appear in the destination thread's history. Show memory preparation as a separate step: “Calls added. Review available summaries to prepare thread memory.” Do not imply that assigning a call automatically performs free or instant AI analysis.

Existing profile history can contain unrelated calls. The prototype must not silently transfer all profile memory into a new thread. Full migration rules are a later architecture decision.

### S9 — Ask about a thread

**Question answered:** Can I retrieve a past detail without reading every call?

Suggested questions:

- “What is still blocking the release?”
- “Why did we keep the first release invite-only?”
- “What changed across the last three meetings?”

Use canned answers based only on the selected thread's mock data. Include source links opening S4. The invite-only question should have evidence in Product review, but no supported answer in Atlas daily.

Unsupported-answer state: “I couldn't find that in this thread's available meetings.” Offer browsing its meetings; do not answer from another thread silently.

Clearly indicate that prototype answers are simulated. This screen demonstrates a proposed retrieval experience, not an implemented capability.

## 6. Walkthroughs the prototype must support

### Primary — prepare, call, remember, return

1. Open Home and choose Atlas daily.
2. Read the current state and inspect the source of an open item.
3. Return to preparation, select an item to bring, and write a note.
4. Start the next call; verify the note and selected item are present.
5. Switch Notes → Assist → Notes without losing text.
6. End the simulated call.
7. Edit one memory suggestion, accept another, and dismiss a third.
8. Return to the thread; verify the record is saved and only accepted updates changed its memory.
9. Start preparation again and see the new state.

### Recover value from existing history

1. Open All calls.
2. Select ungrouped sessions and assign them to Product review.
3. Confirm that history membership changed without silently claiming memory extraction completed.
4. Open one session, read its notes, and return to the thread.

### Investigate an old decision

1. Open Product review.
2. Ask why the first release stayed invite-only.
3. Read the mock answer and open its September 17 source.
4. Ask the same question in Atlas daily and receive the unsupported-answer state.

### Failure and interruption

1. Open a session with a failed summary; read its notes anyway.
2. Simulate retry, pending, then success through the demo controls.
3. Open an interrupted session and observe the incomplete-record label.
4. End another call and choose Review later; verify pending suggestions remain discoverable.

## 7. Interaction and visual constraints

- Meaningful content outranks technical statuses, counters, and provider names.
- Separate tasks, decisions, personal notes, and AI suggestions through labels and hierarchy, not color alone.
- Do not use a completion checkbox for “include in next call”.
- Avoid rendering all prior transcripts in the preparation screen.
- Provide keyboard focus indicators, labeled controls, readable contrast, and no hover-only essential actions.
- Saved feedback must reflect mock state, and navigation must preserve edits.
- Preserve original dates on carried items; show the resolution source separately.
- Make the selected thread and retrieval scope visible during AI interactions.
- Include a demo reset so repeated walkthroughs begin predictably.
- Do not claim screen-capture protection in a browser prototype. The existing desktop app's protected surfaces require separate runtime verification.

## 8. Commercial context, secondary to this prototype

The owner is interested in a license for technical users using their own keys or local models, and a managed subscription for users who do not want provider setup. USD 12/month is an exploratory target, not approved pricing or a verified profitable allowance.

If the prototype includes an AI-access settings screen, show these as conceptual options. Do not invent token allowances, promise unlimited AI, charge money, or imply that managed AI includes cloud storage or synchronization. The main walkthrough should work without visiting pricing.

## 9. What exists and what this prototype proposes

The existing application has profile instructions, profile markdown context, per-session checklists, stored sessions, and post-call digests. Profile `history.md` retains the latest 20 digest entries and is used by relevant Assist requests. That is recent profile memory, not the proposed thread-state and historical-retrieval system.

The existing History screenshot shows repeated profile labels, timestamps, summary statuses, and summary retries. It motivates meaningful session titles and grouping; it is not evidence that thread grouping already exists.

New work includes separate thread identity, session assignment, thread-owned memory, preparation drafts, in-call notes, reviewed memory changes, and sourced historical retrieval. These need implementation design and applicable ADRs after the flow is validated.

Settings ownership should continue to respect ADR-0018. Post-call processing should continue to respect ADR-0019's rule that a digest resolves against the session being summarized. The old brief's “profile is the series” proposal is replaced **for this prototype** by the explicit distinction between instructions and threads; no accepted ADR is superseded by this document.

## 10. Review questions for the owner

After walking through the prototype, answer:

1. Can you identify what matters before a daily without opening several old calls?
2. Is the distinction between assistant style and meeting thread understandable without reading documentation?
3. Does reviewing suggested memory updates feel useful or like extra administration?
4. Can you tell why Yui remembers an item and where it came from?
5. Can you find an old decision faster than in today's History?
6. Do notes and Assist fit together comfortably in the compact live panel?
7. Do daily and product-review threads need shared project memory for your real workflow?

## 11. Onboarding and design consolidation

### 11.1 What to keep from the supplied designs

The owner supplied earlier History/Profile designs, newer thread/style designs, and an eight-step setup design. Treat them as visual references, not evidence of implemented behavior.

- **Earlier History:** keep the thread list, open-item overview, expandable call timeline, and prominent continue action. Do not enable automatic thread-assignment suggestions without a separately designed matching mechanism.
- **Earlier Profiles:** keep the approachable “What Yui should know” editor, reference files, and reusable checklist. Move these to thread preparation, not reusable assistant styles. Reference files are markdown-only in the initial scope; the illustrated PDF is not currently supported.
- **New thread overview:** use it as the main destination. Keep sources, preparation notes, and separate Bring/Done controls. Reduce helper-text density and expose explanations near the relevant action.
- **New style editor:** keep it in Settings and link it from each thread. Styles contain response instructions, not conversation facts. Changing a shared style affects linked threads' future calls; show that scope before saving.
- **New thread creation:** retain the required name and optional style. Make the two-column instructional preview optional detail, not a required first-run reading exercise. Preview examples must use generic fixture content, never another real thread's facts.
- **Old setup:** retain friendly explanations and permission recovery. Remove mandatory device/model selection and the final full-settings inventory from the streamlined path.

The new screenshot's “Decisions” list includes “Request staging access”, which is a task, not a decision. Keep decisions such as “Release to staging before production” distinct from completed work. “2-year term is on the table” likewise describes a proposal, not a settled agreement. Use these distinctions in mock data and labels.

### 11.2 Current repository versus proposed experience

The current `setup-wizard.tsx` defines **seven** steps: welcome, permissions, audio, transcript, answers, profile, done. The supplied eight-step design also contains Privacy; that step is not in the current wizard. A guided setup therefore already exists in code, even though these proposed designs are not implemented.

ADR-0025 removed Whisper and the transcription-engine choice. ADR-0022 specifies Parakeet v3. Do not reproduce the old Whisper-small/medium/Parakeet-v2 selection screen. Show the task, “Preparing on-device transcription”, with engine information in expandable technical details.

Managed answers do not remove OS permission requirements or the local transcription download under the proposed hybrid architecture. Moving transcription to a cloud service would require a separate cost, data-flow, and architecture decision. No such change is approved here.

Do not repeat “Transcript stays on this Mac” as a promise that transcript text never leaves the device: cloud answers can receive selected transcript/context text. Distinguish on-device transcription and local storage from context sent for a cloud answer.

### 11.3 Full journey

```text
First launch
  O1 — Choose how to access AI
       Managed setup → simulated account/access activation
       Own setup → own provider key OR local answers
  O2 — Get ready
       OS permissions + default microphone check
       automatic transcription preparation with visible progress
  O3 — Make the first call useful (optional personalization)
       intended use → suggested editable assistant style
       name first recurring thread OR choose Quick call
  → Thread preparation (S3) or Quick call
  → Short optional guided test / first real call (S5)
  → Saved session and memory review (S6)
  → Next launch: Home shows the thread (S1)
  → Prepare the next call using previous notes and open items (S3)
```

These are **three conceptual stages**, not a claim of three clicks. Managed account activation, payment if required, OS dialogs, and own-key validation may require additional interactions. Do not conceal them behind a false completion indicator or an unmeasured “two minutes” claim.

### 11.4 O1 — Choose access, not an identity category

Title: **“How would you like to use Yui?”**

1. **“Let Yui handle AI setup”** — recommended in the concept prototype. “No API keys to manage. Requires a Yui plan.” Main action: Continue. Simulate account/access activation and expose loading, failure, and retry. Do not assume a free trial or invent payment terms.
2. **“Use my own setup”** — “Connect your provider key or use a model on this Mac.” Expand provider/key setup or local-answer installation only after selection.

Always allow exploration of a clearly labeled sample workspace without claiming live AI is ready. Keep the choice changeable from Settings. Users with an already valid access configuration skip this stage on return.

Do not use “technical”, “business”, or “beginner” as billing/access categories. They confuse professional role with desired setup effort. Do not infer cloud consent from the selected role.

**Trade-off:** recommending managed setup simplifies the flow but depends on a future authenticated and metered service. This branch is simulated in the prototype and must not ship as a functional promise before that service exists.

### 11.5 O2 — Readiness with sensible defaults

Title: **“Get ready for your first call”**

Show a compact readiness checklist with actions only where needed:

| Item                    | Default behavior                                                                              | Recovery / optional control                                              |
| ----------------------- | --------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------ |
| Microphone              | Use the OS default input and display its name                                                 | Change input; test level after permission                                |
| Call audio              | Prepare system-audio capture for the selected supported platform                              | Explain the OS permission using the platform's actual label              |
| Screen context          | Default to the primary display for an explicit screenshot request                             | Show display name and Change; do not capture just because it is selected |
| On-device transcription | Prepare the single supported engine after explicit setup confirmation; no model-choice screen | Download progress, retry, storage/network error, technical details       |
| Answers                 | Validate selected access mode                                                                 | Reconnect account, fix key, or finish local-model setup                  |

Explain that setup prepares capture; starting a call begins listening. A microphone test is a separate explicit action. Selecting a default does not grant OS permission.

For macOS, explain that the relevant screen/system-audio permission can be needed to hear the other side even when the user does not ask for screenshots. Do not promise that “no screenshots” removes that permission requirement.

Let users continue personalization or browse sample data while a model downloads. Gate **Start call** on actual required readiness, with the reason and a direct fix. Do not label a microphone “working” merely because a device exists; a successful input test is separate evidence. No detected speech can mean silence, so offer a device check rather than assert hardware failure.

Permissions denied, return from System Settings, missing device, interrupted download, and access validation failure must have recovery states. Preserve completed configuration when retrying. Additional optional permissions should be requested only for the feature that needs them.

Use plain language for data flow: “Transcription runs on your Mac. Cloud answers use relevant text and any screenshots you choose to send.” Match this copy to the eventual implemented payload policy before release.

### 11.6 O3 — Personalize around the first conversation

Title: **“What would you like help with?”**

Optional use-case choices:

- Team meetings and projects.
- Client conversations.
- Interviews.
- Something else / keep it general.

Selection suggests an editable assistant style and example thread names. It does not determine subscription, cloud access, profession, or thread membership. Use deterministic templates in the prototype; no AI call is needed to initialize a style.

Below that, ask **“Is there a conversation you want to keep coming back to?”**

- Name field, with relevant examples such as “Product review” or “Weekly with Ana”.
- Optional “How should Yui help?” field and style preview.
- Primary action: **Create thread**.
- Secondary action: **Start with a quick call**.
- Skip personalization: use a general style, without generating an invented thread or sample history in the user's workspace.

Creating the thread opens S3 immediately. Empty sections should explain what will appear after a call rather than show fake decisions. Put thread-specific “What Yui should know”, reference documents, and recurring checklist in an optional **Prepare** editor accessible here and later. Do not require filling all of them during onboarding.

Reusable style changes and thread-specific context edits need different controls: “Edit shared style” versus “Context for this thread”. A free-text fact about Acme must not enter every thread using the Sales style.

### 11.7 First successful use and the second call

Replace the old Done inventory with a small readiness confirmation inside the destination: **“Ready for your first call”**, or the specific remaining blocker. Offer an optional short guided test to demonstrate notes and asking; simulated sample mode must remain distinct from a live test that uses the chosen provider.

After the first real call:

1. Save the session record and notes independently of summary success.
2. Show the summary and proposed memory updates when available.
3. Explain once: **“These items will be here when you return to this thread.”**
4. Let the user review now or later.

At the second call, show the previous state and notes with clear sources. That is the activation milestone this design aims to demonstrate: the user gains value from earlier work without rebuilding context.

### 11.8 Additional prototype walkthroughs

- **Managed / team meetings:** choose managed access, simulate activation, grant mock permissions, keep device defaults, choose team meetings, create Product review, prepare and start. No provider names or keys are required in this route.
- **Own key / client work:** choose own setup, simulate key validation failure and recovery, create a client thread using the suggested style. No “developer” identity is required.
- **Local answers:** choose own setup and local answers; show download readiness for both answers and transcription without pretending they are the same component.
- **In a hurry:** skip personalization, start Quick call when ready, and assign it to a thread later.
- **Download pending:** continue to preparation, observe Start blocked, complete the mock download, then start without losing preparation notes.
- **Existing user:** open the familiar workspace without forced new onboarding; offer thread organization and style conversion as a separate, optional migration flow. Never silently mix or discard existing profile history.

### 11.9 Decisions still needed before implementation

1. Managed access activation: paid-first, trial, or other entitlement. Prototype assumes simulated valid access, not an approved commercial policy.
2. Shared style versus per-thread overrides: prototype separates shared response instructions from thread context; arbitrary style overrides need an explicit editing model.
3. Migration of current profiles: propose previewing how instructions become styles and how context/history is assigned, with owner confirmation for ambiguous calls. No automatic migration is specified.
4. Platform/device eligibility and data-flow copy: validate against supported runtime behavior before claiming readiness or privacy guarantees.
5. New ADRs for thread ownership/memory and managed access remain prerequisites to production work. This onboarding proposal preserves ADR-0025's single engine and ADR-0018's main-owned settings; it does not reopen either decision.

## References

- Clickable prototype of O1–O3 and the empty S3, built from section 11: [Yui Onboarding v2 in Claude Design](https://claude.ai/design/p/b794d6a2-22f2-442a-850d-f9df797d9a7b?file=Yui+Onboarding+v2.dc.html). S2, S3, S7, S8, S9 and Assistant styles live in [Yui Meetings](https://claude.ai/design/p/b794d6a2-22f2-442a-850d-f9df797d9a7b?file=Yui+Meetings.dc.html), and S4 and S6 in [Yui Meetings 2](https://claude.ai/design/p/b794d6a2-22f2-442a-850d-f9df797d9a7b?file=Yui+Meetings+2.dc.html), in the same project. S1 Home and S5 live panel are not prototyped yet. The full file map and the prototype colour decision are in [`2026-10-16-claude-design-project-map.md`](2026-10-16-claude-design-project-map.md).
- Earlier local brief: `../ia-home-brief/docs/specs/2026-10-15-home-profiles-recurring-calls.md` (separate worktree; not a portable repository link).
- Current behavior: `packages/overlay-core/src/digest.ts` and `apps/desktop/src/main/ai/ask-session.ts`.
- [ADR-0018](../adr/0018-settings-are-remembered-and-owned-by-main.md).
- [ADR-0019](../adr/0019-a-digest-resolves-against-its-own-session.md).
- Market references consulted during the preceding discussion: [Granola](https://www.granola.ai), [Fellow](https://www.fellow.ai). These support comparison of product flows, not proof of demand for Yui or validated pricing.

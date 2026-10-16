# Yui profiles, threads, quick calls, and notes — interactive UI prompt

**Status:** ready to give to Claude Design, 2026-10-16. Prototype work only; not production implementation or verified behavior. Companion specification: [product contract](2026-10-16-profiles-threads-and-session-launch.md); decision: ADR-0048.

Copy the prompt below into the existing Yui Claude Design project. Attach the owner's Profiles and History screenshots and this companion specification when available. The prompt is self-contained if the design tool cannot read repository paths.

---

## Task

Improve the existing Yui desktop UI into a complete, clickable experience. I want to use the flows, not review disconnected screen mockups. Start from the supplied Profiles and History screenshots and the existing Yui design files. Preserve the recognizable dark desktop shell, three-column library/editor structure, quiet borders, restrained purple primary actions and compact typography. Apply the project's Niway design tokens when available. Do not replace the application with a generic dashboard or add marketing decorations.

Keep Home, Profiles, History, Settings and Shortcuts in navigation. Refine their content and connections. Build all missing surfaces needed for the scenarios below, with deterministic mock data and state that survives navigation within the prototype. Use English UI copy. Label the demo as a prototype; no real recording, inference, uploads, provider requests or filesystem access.

## Product contract — do not reinterpret

- **Profile:** reusable help for a situation, with instructions, reference material and a checklist template. Examples: Sales, Technical interviewer, 1:1 support, Presentation coach. General is ready to use.
- **Thread:** a continuing subject with its own context, references, calls and reviewed memory. Examples: Acme renewal, Candidate Maya — staff engineer interviews, Weekly with Tom, November presentation.
- **Session:** one call using one profile and optionally one thread. One thread can contain calls made with different profiles; one profile can serve unrelated threads without sharing memory.
- **Quick call:** General help, no thread, no prior thread memory, no organizational setup wizard. It is saved normally. Every call has a profile; there is no “No profile” option.
- **Not in a thread:** a valid permanent state. Calls retain notes, transcript, answers, checklist and available summary. They can be assigned later.
- Profile-to-thread and thread-to-profile defaults are shortcuts only. Starting from a thread preserves that destination even when Help changes. Per-call choices do not silently edit defaults.
- Session notes are one record visible from both History and the thread, not duplicated documents. Notes are not automatically accepted facts or future-call memory.
- A local-only restriction on a profile, thread or session wins over a cloud preference. Missing local capability never silently falls back to cloud. Local storage is not the same as local processing.

## Build these connected surfaces

### 1. Home and compact pre-start controls

Make Quick call immediately accessible. Show recent threads with Continue, and a clear way to start with a profile. Home changes with the state:

- **No threads yet:** Quick call and **New call** lead. Creating a thread is optional.
- **Threads exist:** “Continue a thread” is the main entry — recent threads, each with its default profile preloaded and editable. New call sits below; Quick call stays one action away.
- **From Profiles:** start with that profile and its optional default thread.

New call never asks the person to pick a profile first: **General** is selected and can be changed. Each entry converges on a compact pre-start area, not a multi-step wizard:

**Help: Sales · Thread: Not in a thread · Answers: On this Mac**

All applicable choices are editable; effective processing restrictions explain their source. Start is the primary action. Thread selection includes Not in a thread, existing threads and New thread. New thread requires only a name; other context is optional.

Starting from a profile proposes its optional default thread. Continuing a thread proposes its default profile. Quick call explicitly ignores any General profile thread shortcut. Make the destination visible before Start, and preserve it when changing Help during a thread launch.

Show readiness errors with a concrete action, without forcing profile/thread creation. Include a local model unavailable state in the demo.

Preparation includes a short, optional **Objective of this call** section, not another required field. Prepared from a thread, the draft belongs to that thread's next call; prepared from Home without a thread, it belongs to the launch. At Start it moves once into the session; if no call starts, or Start fails, it stays. It never becomes thread context or profile instructions.

### 2. Profiles editor

Retain the existing list/editor structure. Rename the example profiles to reusable helpers rather than clients or meeting series. Show:

- Name and “How Yui should help”: purpose, priorities, approach and what to avoid.
- **Reference material**, not “Notes”, for reusable documents. Use Markdown examples only; no PDF ingestion controls or supported-PDF claims.
- **Checklist template**, with add, edit, remove and reorder. Explain that each call gets its own copy; checking a session never edits the template.
- **Default thread — optional**, initially Not in a thread. Helper text: “Preselected when starting from this profile. You can change it before starting.” Do not say all calls with a profile continue the same thread.
- Answer-processing preference and a clearly distinguished local-only restriction. A preference never overrides a thread restriction.
- Saved/unsaved/error feedback and visible affected defaults where applicable.
- For a profile that existed before threads, its **earlier history**, read-only, with: “The earlier history is still available. Organise calls into threads to use their context in future conversations.” It is not used by Assist and nothing new is added to it.

### 3. History library and thread detail

Preserve the successful thread list + summary + chronological calls composition. Make Threads and Not in a thread discoverable, with access to all calls and useful search against mock titles/names. Ungrouped calls are ordinary records, not warning cards that disappear when an organizational suggestion is dismissed.

Thread detail includes:

- Name, context/reference access, default helper, confidentiality setting, Continue thread.
- Open commitments with source links and explicit Resolve actions.
- Reviewed decisions separate from proposals and pending review suggestions.
- Preparation notes for the next call, with saved state.
- Chronological calls with meaningful editable titles, date, duration, the profile used, and summary/review status. Call numbers are secondary.
- Click-through access to notes, answers, transcript and available summary.

“A two-year term is on the table” is a proposal, not a confirmed decision. Use a confirmed outcome such as “Pilot extended to 30 September” for the Decisions section. Every decision/open item opens its source session. Do not fabricate transcript timestamps where the mock source has none.

### 4. Ungrouped session detail and assignment

Show a complete ungrouped call with editable title, recorded profile, date, notes, answers, checklist, transcript and summary state. Add **Add to thread…** with existing-thread picker, New thread and destination confirmation.

On confirmation, insert the call by its original date into the selected thread, preserving all content and the recorded profile/execution settings. Show: “Call added. Review available summary suggestions to update thread memory.” Do not auto-accept decisions or simulate automatic re-analysis.

Do not include “Sounds like Acme” automated matching as a released feature. Do not expose moving an already-threaded call to another thread in this prototype's release flow. Assignment to a local-only thread must not rewrite a previously cloud-processed session's historical processing label.

### 5. Live call panel

Build a compact panel around 580 px wide, with a visible thread name or Not in a thread, active profile and effective processing location. Connect it from every Start action.

Include access to Answers, the existing conversation/transcript surface, Checklist, Notes and Recaps. Tabs or another compact arrangement are acceptable; do not silently delete existing capabilities to fit Notes. Switching between asking and taking notes preserves both drafts.

Checklist rows distinguish:

- Template rows copied from the profile.
- Session-only reminders.
- Carried commitments, with source date and source-session link.

**Bring to this call** is selection before Start. **Addressed in this call** marks the carried session row and queues a proposed resolution for review; it does not close thread memory. Make that consequence visible. A separately labeled **Resolve pending item** is an explicit human memory edit, with undo and a source/action record. Never make a generic checkbox silently mean both.

Notes are a plain writing area with simulated Saving, Saved and save-error states. Copy must explain actual use:

- Local: “Assist can use these notes in this call. They are processed on this Mac.”
- Cloud: “Assist can use these notes in this call. Content used is sent to the selected provider.”

Storage disclosure: “History and notes are stored on this Mac.” Do not claim that local storage means nothing leaves the device. Keep global Defaults visually separate from the effective call settings.

Provide simulated Pause and End. No actual microphone capture is required.

### 6. End-call review

End saves the mock session and opens its review. Notes and the session record are separate from **Suggested memory updates**. Suggestions have sources and Accept, Edit, Dismiss. Review later leaves suggestions pending without blocking another call. Failed summary state retains notes/transcript and offers simulated Retry without invented suggestions.

For an ungrouped call, show optional Add to thread and an equally valid Done action. Never require organization to finish. Assignment does not itself accept suggested memory updates.

### 7. Session notes in history

Open the same session notes from both a standalone session and its thread's timeline. Editing updates the same mock object. Show that “I think the client has no budget” remains a personal note, not a participant agreement or a confirmed thread fact. Thread preparation transfers once into the next session at Start; starting no call leaves the preparation draft intact.

## Required interactive walkthroughs

Provide a small scenario launcher and Reset demo. Use consistent, clearly illustrative people/dates/data throughout.

1. **Start without setup:** Quick call → write a note and add a reminder → End → Done without a thread → find the saved call under Not in a thread.
2. **Organize later:** open that call → Add to thread → Acme renewal → see its original date/profile/notes in the timeline; reviewed memory remains unchanged until a suggestion is accepted.
3. **Same helper, isolated clients:** start Sales for Acme, then Sales for Beacon. Each thread displays only its own history and memory.
4. **Same story, different help:** Continue Acme renewal → change Sales to Engineering → Start. The destination remains Acme, the prior Sales calls stay visible, and the new session records Engineering.
5. **Template versus commitment:** bring “Send the proposal” → mark Addressed → see the thread item still open and a pending review. Accept the resolution after End. Separately demonstrate explicit Resolve with Undo. The profile checklist template is unchanged.
6. **Notes survive navigation:** type a note and an Ask draft → switch tabs → retain both → End → find and edit the same note through History and thread navigation. Do not promote it to a decision.
7. **Privacy wins:** choose a cloud-preferring profile for a local-only thread → effective answers stay local with an explanation. Toggle simulated local-model-unavailable → actionable block, no cloud fallback. Show a local-only Quick call without creating a thread.
8. **Incomplete outcomes:** failed summary and save-error scenarios preserve existing content, distinguish unsaved writing from saved notes, and never claim nonexistent memory updates.

## Visual and interaction quality

Use around 1280 × 800 for the desktop and check smaller heights with scrolling. Keep primary actions visible and labels readable. Purple is an accent, not a glow or background wash. Provide accessible contrast, visible keyboard focus, meaningful button labels, and keyboard-operable dialogs with clear Cancel/Back actions. Do not rely only on color to distinguish pending, saved, blocked or confidential states.

Reuse the existing visual language and components. When the project has separate Home, Meetings, Review and onboarding design files, connect their entry points coherently. Existing onboarding remains first-run access/readiness; do not route every new call through it.

## Deliverables

1. A runnable clickable prototype with all walkthroughs completed through actual mock-state transitions, not toast-only stand-ins.
2. A screen map identifying which existing files were refined and which surfaces were added.
3. A brief list of simulated capabilities and implementation dependencies, separate from product UI.
4. A walkthrough checklist reporting which scenarios can be exercised and any gaps.

Judge success by whether a person can start immediately, identify the helper and destination before Start, recover their notes, and continue the right story without mixing histories or confusing discussion with completion.

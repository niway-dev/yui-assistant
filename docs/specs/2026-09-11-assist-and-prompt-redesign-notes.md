# Assist and prompt redesign — discussion notes

> 2026-10-27: unsourced third-party claims withdrawn before publication; dated, sourced price points kept.

> **Status (checked 2026-10-16):** Historical discussion notes, not a spec. The accepted scope was implemented (see
> `2026-09-11-assist-and-prompt-redesign-design.md`). Current description: `apps/documentation/src/content/docs/desktop/flow/panel.mdx`.

> Companion to `2026-09-11-assist-and-prompt-redesign-design.md`. Raw input
> gathered while the design is being discussed; folded into the design once a
> point is decided. Not a spec. Earlier open proposals are historical; the
> design and its acceptance guide record the current accepted scope.

## Input from the 2026-09-11 test call

- One live test call on `main` after PR #40, Gemini as the provider.
- Screenshots sent during the call: a spreadsheet, a coding challenge.
- Results were mixed. The model did not solve on the first try. It only
  solved after being told explicitly: "solve this problem", "show me the code
  to solve it".
- Wanted behaviour by content type:
  - Spreadsheet: analyse it and give a briefing.
  - Code challenge: solve it, in an easy scripting language (JavaScript or
    Python) unless the screen shows a specific language.
  - General AI questions: be smarter, have more information and context.
- Wanted delivery when asking for help: fast to read, not a wall of text.
  Context tools may help the model get more information.
- The recurring complaint: answers are too long and cluttered, too much
  context in the answer itself.

## The three-tier answer format (from the person, verbatim intent)

```
<first:  the solution, or a summary comment on the problem — at most 2 lines>

<second: the resolution as code, or the more elaborate explanation>

<third:  the full explanation — edge cases and the rest>
```

The point is reading order: the solution comes first and can be read alone;
the elaboration follows for whoever keeps reading. This is what makes a call
flow. It matches the "answer first" rule already in the design and refines it
into a fixed shape that can be enforced by the prompt and, later, rendered as
collapsible sections in the overlay.

Design implications to discuss:

- Tier 1 leads. Tier 2 is required when it contains the usable solution;
  cutting it can leave broken code or an incomplete formula. Output caps
  must not be treated as safe section boundaries. Prefer prose budgets and
  deliberate detail delivery over truncation.
- The overlay could render tier 1 always visible and tiers 2 and 3 behind a
  disclosure. A stable separator between tiers (a blank line plus a fixed
  marker, or a heading convention) can support parsing, but model compliance and incomplete streaming output
  still need validation; a heading convention alone is not a guarantee.
- For "What should I say?" the tiers become: the line to say, supporting
  facts, and background.

## Ponytail (`DietrichGebert/ponytail`, MIT)

What it is: a ruleset for AI coding agents that pushes for minimal code, the
"lazy senior developer" posture. Its core is a decision ladder applied after
understanding the problem:

1. Is it needed at all?
2. Does the codebase already have it?
3. Standard library?
4. Native platform feature?
5. Already-installed dependency?
6. Can it be one line?
7. Only then, minimum viable code.

Explicitly not lazy about: understanding the problem, validation at trust
boundaries, error handling that prevents data loss, security, accessibility,
anything explicitly requested. Non-trivial logic gets one runnable check.
Reported effect on agentic coding tasks: about half the code, about a fifth
less cost, about a quarter faster.

What transfers to our product, revised after the user's clarification:

- Prefer the simplest correct, usable solution within the **visible target
  language and constraints**. TypeScript input gets TypeScript output;
  Python stdlib is irrelevant to that solution.
- Read the supplied problem carefully, then avoid unnecessary scaffolding,
  abstractions, alternative implementations, or prose.
- An example and expected output can support Details. This is not evidence
  that the code ran, and essential correctness conditions belong earlier.

What does not transfer:

- Repository search/review, installed-dependency discovery, agent lifecycle,
  hooks, audit commands, or a mandatory execution workflow. This is a live
  call with spontaneous questions; no codebase is assumed to exist.
- Optimizing for one line regardless of readability, or switching languages
  because a different standard library produces shorter code.
- Its coding-agent measurements as predicted savings for this application.

Use independently written product instructions. The spec's section 4.2.3
now records the confirmed same-language contract and evaluation examples.
The three-tier reading order is incorporated in section 4.2.1; delivery of
Details is still a proposal, not a confirmed decision.

## Clarification incorporated in this revision

Confirmed by the user:

- Assistance happens during calls, with questions that arise spontaneously.
- No repository or codebase access should be presumed.
- If the screenshot specifies a programming language, use that language
  and its compatible facilities. Preserve the task's usable interface.
- Continue discussing the design in depth before implementation.

Still proposed:

- Explanation language follows the explicit preference or conversation,
  independently of the programming language.
- Language-free tasks default to TypeScript (now confirmed; supersedes the
  earlier Python proposal).
- Generate full Details on demand versus generate and collapse immediately.
- How Assist combines screen and call evidence, and how it identifies the
  latest relevant question when the two sources concern different tasks.

## Still unknown from the test call

- Whether the failing asks were sent from an empty composer with
  Cmd/Ctrl+Enter (Vision Ask, general mode) or with typed text.
- Which Gemini model was selected in the profile.
- The exact request mode and attached sources. An active session alone does
  not attach its transcript: the current Vision Ask explicitly uses general
  mode. Do not infer payload contents merely from being in a call.

## Latest user decisions: directness, customization, and separate contexts

- Reduce verbosity and lead with the result/summary without reducing solution
  quality. Code length is governed by the task, correctness, and clarity.
- Preserve the visible programming language; default to TypeScript when no
  language information exists. It is the user's own stack.
- Support predefined actions plus user customization under a product master
  instruction. Text accompanying a screenshot adds explicit intent.
- Let the user choose whether a capture belongs to the call, is one-off, or
  belongs to a separate set of questions with a mini context. Avoid reusing
  irrelevant evidence merely because requests occurred during the same call.
- Later, collect multiple captures of code/pages into one task context and
  answer using the selected set. Preserve observable evidence, extracted code,
  and summaries rather than relying on a hidden reasoning chain. Accuracy
  still depends on readable, complete evidence.
- Detail delivery remains undecided. The user requested concrete examples
  explaining “generate everything and collapse” versus “generate on demand.”

Folded into the spec in sections 4.2, 4.4, and 5. UI labels, retention and
storage behavior, custom-action schema, and phase boundaries remain proposals.

## Latest clarification: bounded continuity without thread proliferation

The user accepts a separate explanation-only request: initial answer/solution
stay unchanged; only the explanation is generated later. This supersedes the
open delivery alternatives recorded above. Relevant original input still
needs to be supplied to that request.

Continuity is domain-general: a materials investigation can evolve over ten
minutes, just as a coding problem can span captures. Some questions should
remain isolated. The user explicitly wants to avoid a complicated thread UI
and unbounded context as calls get longer.

Recorded proposal in design section 4.5: one active topic, Continue/One-off
behaviors, explicit New topic, a compact evidence-linked summary and bounded
recent exchanges/transcript. No automatic thread creation. Multiple saved
workspaces and “Continue separately” are deferred. The initial default mode,
UI controls, token budgets, and compaction implementation are still open.

Summaries track conditions, units, corrections, sources, and unanswered
questions, not hidden model reasoning. Preserve original evidence separately;
never treat a compressed summary as a guarantee of exact recall.

## Panel inventory and discoverability

The user proposes quick-action badges/buttons directly above the input, as
marked on their panel screenshot. They request one consolidated list of core
capabilities so behavior does not depend on developer memory or undocumented
properties. Design section 4.6 is now that catalog: entry point, behavior,
boundaries, layout, acceptance criteria, and explicitly deferred capabilities.
The initial action set and other scope cuts are proposals pending discussion.

## MVP catalog accepted — ready for implementation and evaluation planning

The user accepted the panel capability list and requested documentation for
trying it. The design now marks product scope as accepted, not implemented.
The companion test plan records fixed sample inputs, expected behavior,
context isolation checks, UI discovery checks, provider comparison procedure,
and a blank run log. No live provider or application acceptance tests have
been executed as part of this documentation work. No commit requested.

## Review of the accepted design, 2026-09-11 (gaps to close before planning)

Checked against `ask-session.ts`, `reasoning-provider.ts`, `session-context.ts`,
`payload.ts` and the settings shape. Numbered for discussion; none is resolved.

**Contradictions inside the design**

1. Section 3.3 still lists "Solve this" and "Follow-up questions" as shipped
   actions; 4.6 defers both. Section 3.2 still calls Assist's sources an open
   question; question 3 is resolved. Section 4.3 ("what changes in code")
   predates 4.4–4.6 and names none of: topic state, source sets, Explain
   solution, event schema changes. Mark 3.2/3.3/4.3 superseded or rewrite.
2. Precedence is stated three ways. 3.1: playbook sits above the product
   layer. 4.1: playbook controls voice and facts only. 4.2: "playbook sets
   voice and personal context, this contract supplies default task
   behaviour". Decide what happens when a playbook says "always answer as
   three bullets" or "never write code": does it override the core's format
   rules or not? One sentence, in one place.
3. Recap over "only selected call/topic sources" conflicts with the bounded
   transcript window: a 45-minute call cannot be recapped from the last N
   turns. The session digest already exists (`session-manager.ts`); Recap
   should read digest plus recent window, and the design should say so.

**Unspecified behaviour**

1. Does pressing Assist capture the screen? Some other assistants do; test A01 assumes
   it ("send F1 screenshot with Assist, empty composer"); 4.6 says Assist
   works "from selected evidence", which implies a prior Capture step.
   Decide: Assist = capture + ask, or Assist = ask over what is attached.
2. Assist with nothing attached, no call source and an empty composer: the
   design says "does not invent a task" but not what the UI does (disabled
   with a reason, or sends and the model replies "nothing to do").
3. `AskMode` (`context` | `general`) is the only boundary the code enforces,
   and it also gates the notes tool (`withProfileNotesTool` in
   `reasoning-provider.ts`) and the badges. The design replaces it with a
   source set (screen, call excerpt, profile notes) crossed with a topic mode
   (continue, one-off, new). Write the mapping: which source enables the
   notes tool, which combination triggers the capture-cutoff barrier
   (`prepareContext`), and how the four badges become source badges.
4. The capture-cutoff barrier is not mentioned. "What should I say?" needs
   it more than anything (the latest question may still be transcribing).
   State that any request with the call source enabled runs the barrier.
5. Where the active topic lives. There are two renderer windows (composer
   and detached panel); topic mode and summary must live in main, per
   session. Say whether a topic survives session end and app restart.
6. Compaction is a model call. Which provider runs it, what it costs, and
   what happens on a confidential profile (local model only). If the local
   model is text-only, a topic summary that includes screenshot evidence
   cannot be produced there.
7. Explain solution must re-send the original evidence. The screenshot
   persists (`imageRef` on `AskEvent`), but the transcript excerpt and
   topic summary used by the original Ask are not recorded anywhere.
   Either persist the assembled source references per Ask, or Explain
   re-derives them and the design admits it may differ. Also: the
   explanation is a new event that must reference its parent Ask; the
   thread projection needs that link. And a text-only local model cannot
   explain an image-based answer (existing refusal applies).
8. `question: null` on `AskEvent` currently means "asked about the call"
   and renderers special-case it. With named actions the event needs an
   `action` field so the thread can label "Assist" vs "Recap"; old events
   keep the null convention. Backward compatibility precedent: `mode`.
9. Existing profiles carry the full old `BASE_INSTRUCTIONS` text in
   `profile.md` ("never speak on your own", "keep answers short"). Under
   the new layering that text becomes the playbook and re-imports the
   passivity the redesign removes. Not an implementation detail: decide
   whether an unmodified seed body is detected and replaced, or every
   existing profile is left as is and the user edits by hand.
10. "Configured preference" for the coding language (core prompt, 4.2) has
    no home. Either a settings field, or playbook text, or drop the clause
    and keep TypeScript as the only default.
11. Explanation-language fallback: with no typed text and no call source, the
    core falls to the screen's prose language, so a Spanish user gets an
    English explanation for an English challenge. The app already has a
    `locale` setting (ES/EN); use it as the fallback before screen language.
12. Which global shortcuts map to which actions. `askAboutTheCall` and
    `ask:analyze-screen` exist in the shortcut catalog (`shortcuts.ts`),
    with user-rebindable keys. Adding Assist/Recap means new catalog entries
    and a default-binding migration; state it.
13. "Relevant call context" is used in two senses: a recent window (4.5)
    and "explicitly relevant evidence" (which sounds like retrieval, a
    non-goal). Pin the MVP to a recent window, with proposed starting
    numbers so implementation is not blocked on measurement (e.g. last 15
    minutes or 40 turns, whichever is smaller; summary ≤ 400 tokens; total
    volatile budget per model), and measure afterwards.
14. The screenshot that "narrates the assistant's own interface" means the
    overlay was inside its own capture. That is a capture-path question
    (ADR-0008 territory), not a prompt one. Verify separately; the prompt
    fixture A15 is a mitigation, not the fix.

**Test plan**

1.  No case covers a confidential profile after the redesign (local model,
    screenshot refused, notes allowed). Add one.
2.  A01 depends on gap 4. C03 ("make original evidence unavailable") needs a
    defined way to make it unavailable; today the screenshot file is the
    only evidence and deleting it is the only lever.
3.  Gate 3 (budgets configured) blocks every continuity case; gap 16's
    starting numbers unblock it.

**Still factual, still open**: question 1 (empty composer or typed text,
which model, whether a session was active).

## Review follow-up and discussion pacing

The user requests batches of at most two topics and asks that all findings
and feedback remain on the roadmap. The companion
[decision roadmap](2026-09-11-assist-and-prompt-redesign-roadmap.md) records
all 20 findings, corrections from code inspection, accepted direction,
remaining proposals, and deferred scope.

Latest clarification: Assist can work with text or selected conversation
without a screenshot. Prefer the last message or roughly three recent
messages to identify the other person's question; otherwise briefly describe
the topic and suggest useful ideas. Exact message units, source selection,
and empty-state behavior remain to be defined in batch 2.

Current batch: explain “playbook” as editable profile instructions, then
resolve Recap coverage. Screen controls and Assist input behavior follow in
the next batch. Existing digest is post-session; a running call summary would
be new behavior, distinct from the active-topic summary.

## Accepted follow-up: manual timeline Recaps

The user approved editable profile instructions composed with the product
instruction, then manual Recap generation via the action row. Recap provides
traceability and can compress compatible context; each remains a timeline
event. A dedicated Recaps tab is a filtered, better-formatted view of the same
records, with expandable detail. No periodic live generation or toggle needed.

Local text processing is preferred when compatible and available; it does
not consume Gemini tokens. Long first requests may need chunking. Cloud use
must be explicitly configured/permitted, never a silent fallback. Images are
excluded from the text-only recap source; optional retained screenshot notes
are deferred. See design 4.7 and the roadmap for current scope and caveats.

The next batch remains screen selection/capture and Assist input behavior.

## Latest simplification: actions without manual setup

User approves Help me, rejects “Solve screen” as wording, and wants a distinct
screen shortcut that captures/sends immediately. Help me must not accept a
screen attachment. Both actions can use optional typed intent; no-text is the
primary call workflow. Manual screenshot attachment/previews are possible
secondary functionality, not core MVP. Working proposed screen label: Look here.

The session is a simple trace of conversation, asks, answers, and manual
Recaps, with filtered tabs. No user-managed active topics or call restart.
Compare effectiveness with/without typed clarification rather than requiring
manual setup to obtain help. Design 4.8 supersedes earlier conflicting scope.

## Consolidated spec and implementation plan

Final user-approved labels are Assist me and Analyze screen. The user requested
an implementation plan and the spec for further refinement. The design has been
rewritten into one current contract, removing the accumulated conflicting topic
and action proposals. Historical decisions remain here, not as active requirements.

The companion implementation plan contains P0–P7 work packages, dependencies,
repository anchors, review proposals, verification commands, and a mapping from
historical tests to final MVP scope. Numeric budgets, source/tool mapping,
provider-setting UX, migration and outside-call evidence persistence remain
explicit proposals. No implementation or live acceptance runs were performed.

## 2026-09-11 — contracts frozen, executable plans written

The user closed every open decision and asked for implementation-grade detail.
The spec was rewritten as one contract (verbatim prompt texts, types, policy
table, algorithms, event schema, numeric values). The plan document became a
delivery index; three executable plans live in `docs/plans/`
(`2026-09-11-assist-block-{1,2,3}-*.md`) with per-task tests, code, commands
and commits. The test plan was rewritten to map requirements to those tests
plus the manual and live cases. The roadmap is historical from this point.

Defaults fixed without a separate discussion, so they can be vetoed here:
Analyze screen includes profile instructions but not notes; general typed Ask
gets no profile text; `recapReasoningMode` defaults to local; the recap
checkpoint feeds every bounded transcript; all actions require a session;
`question: null` without an action is treated as `assist-me` for old callers.

# Contextual vision Ask — roadmap

> **Status, 2026-09-10: P0 and P1 implemented on `feat/contextual-vision-ask`.
> P2–P4 remain proposed backlog.** Captures the product slice after live Ask: a
> screenshot that a cloud model can actually inspect, and concise, useful
> context for a question raised in a live conversation. P2 onward is
> deliberately not an implementation plan; benchmarks and provider tests are
> required before any of it ships.
>
> **Where the build diverged from this document.** P1 shipped an explicit
> `AskMode` switch — Enter sends a General Ask, an "Ask with my context"
> control sends a context Ask — rather than the wording-based router described
> below under _Live rescue_. That router is a P2 concern and was not built; the
> explicit control is its correction path, available from the start rather than
> added after a misroute. The mode is enforced as a data-flow boundary in
> `ask-session.ts`, not as an instruction the model is asked to honour: a
> General Ask assembles no notes, history, checklist or transcript, and never
> requests a capture cutoff.
>
> **Amendment 2026-10-13.** Enter and the primary button now send a _context_
> Ask; General Ask is the secondary button, "Ask without call context". Seen
> live: a typed question answered "I can't see the conversation" while the
> Thread showed a transcript. The data-flow boundary above is unchanged; only
> the default mode moved. The "Enter sends a General Ask" wording below is the
> original P1 design and no longer describes the build.

## Why this exists

The assistant receives three kinds of input: a typed question, a live
conversation, and the screen. They are currently adjacent but not one
interaction. A capture is persisted as a standalone `screen` event, and the
thread guesses that a later Ask used it by looking back 30 seconds. The UI
does not pass the captured `imageRef` to `AskRequest`, so the cloud model is
asked about a screenshot it never received.

The same problem appears with conversation context. Sending an entire
transcript on every question is slow, expensive, hard to read, and exposes
more meeting material than the answer needs. The product should instead give
the person a practical rescue when a question arises in the call: the few
relevant facts, the recent exchange, and a direct answer.

## Product language

| Term               | Meaning                                                                                                                                  |
| ------------------ | ---------------------------------------------------------------------------------------------------------------------------------------- |
| **General Ask**    | A typed question answered from general reasoning. It carries no call or profile material unless the person explicitly attaches a screen. |
| **Vision Ask**     | An Ask with one explicit screenshot attachment. A cloud vision-capable provider receives the PNG bytes and the instruction together.     |
| **Live rescue**    | A question that uses a compact **Live Context Pack** from the active call, rather than the whole transcript.                             |
| **History lookup** | An explicit request to use previous-session summaries and profile notes. It is never silently included in a General Ask.                 |
| **Context Pack**   | The bounded evidence sent with a Live rescue: recent turns plus the few locally retrieved fragments relevant to the question.            |

`screen` remains a standalone durable event only for an intentional manual
capture. An image used in an Ask belongs to that Ask, not to nearby Ask rows.

## Interaction

### General Ask

The composer is single-line again. **Enter** sends its text as a General Ask.
There is no multiline mode in the initial rescue flow: speed during a call is
more valuable than composition inside the overlay.

### Vision Ask

**Command/Ctrl + Enter** captures the selected display and immediately runs a
Vision Ask.

- With typed text, that text is the instruction for the image.
- With an empty composer, the app supplies: “Analyze this screen. State what
  matters, identify the task or problem, and give concrete next steps. If it
  is code, explain the issue and propose a fix step by step.”
- The answer records that it used the screenshot. The thread renders that one
  image inside its matching Ask bubble only.
- A text-only local model refuses an image Ask with an actionable cloud-model
  alternative; it never silently drops the image.

The screenshot is saved locally first, then its bytes are read by main and
sent as a provider image part for that one request. It is not represented to
the model by a filename, thumbnail, or prompt text.

### Live rescue

The product can route a narrow class of clearly call-related questions to a
Live rescue, for example: “What did they just ask?”, “What are we discussing?”
or “Help me answer this technical question.” The first version uses only the
typed question for routing and falls back to General Ask when uncertain. It
must not infer a history lookup.

An explicit **Use the call** affordance and keyboard shortcut remain available
as the correction path. A person should not have to reformulate a question
when the lightweight router is uncertain.

### History lookup

“Search my previous calls” is a separate, explicit action. It searches the
selected profile's notes and session summaries, returns the smallest useful
evidence, then answers from it. It is not part of the automatic Live rescue.

## Context Pack

The first implementation uses deterministic local retrieval; it does not add
an embedding service or a second model call.

1. Freeze the existing Ask cutoff so speech after activation is excluded.
2. Keep the most recent complete exchange before that cutoff.
3. Normalize the typed question into keywords and find matching speech turns,
   checklist items, and current-profile notes.
4. Include a bounded number of matching fragments with their speaker and
   timestamp, plus neighboring turns needed to make each fragment intelligible.
5. State in the model instruction that the pack is evidence, not exhaustive
   meeting truth; it must say when the material does not answer the question.

The measured token budget, fragment count and recency window are intentionally
open. They must be measured with Spanish and English calls before becoming
constants. The Context Pack belongs in the volatile Ask suffix; profile
instructions and static notes retain the stable-prefix rule from ADR-0007.

## Privacy boundary

| Ask type       | Material sent to a cloud provider                                         |
| -------------- | ------------------------------------------------------------------------- |
| General Ask    | Typed question only.                                                      |
| Vision Ask     | Typed or supplied visual instruction and the one explicitly captured PNG. |
| Live rescue    | Typed question and its compact Live Context Pack.                         |
| History lookup | Typed question and the explicitly selected profile evidence.              |

The existing confidential-profile hard stop remains authoritative: no cloud
request is made for that profile. Source badges in the answer make the material
used visible after the fact. They ship as of P1, reading `AskEvent.mode` and
the Ask's own `imageRef`: `Screen`, `Live call`, `Profile`, `General`. Each is
recorded by `ask-session.ts` as it builds the request, so a badge reports the
boundary that was enforced rather than restating an intention.

## Durable model and projection

Add an optional image reference to the durable `ask` event, and an optional
`mode` recording the source boundary the request was held to. A completed
Vision Ask persists its own `imageRef`; the thread projection renders it
directly, and the source badges read `mode`.
Remove the 30-second `lastScreenshot` attachment heuristic from new
projections. Existing standalone screen events remain standalone rather than
being retroactively claimed by a later question.

No partial answer or failed capture becomes a completed Ask. A failed Vision
Ask may retain its standalone manual capture only when the person deliberately
requested one; shortcut-driven capture-and-analyze otherwise leaves no
misleading thread item.

## Delivery slices

1. **P0 — Correct Vision Ask. Done.** `thread:capture-screenshot-for-ask`
   saves an attachment without writing a standalone `screen` event; `AskEvent`
   carries its own `imageRef` and the projection attaches only that; the
   30-second heuristic and its `screenshotAttachWindowMs` option are deleted.
   `gemini-provider.test.ts` pins the last hop — the SDK receives the
   screenshot as `inlineData` bytes, never as prose naming a file.
2. **P1 — Fast screen rescue. Done, with one deviation.** Enter sends a
   General Ask. Command/Ctrl+Return is the existing global shortcut, which now
   broadcasts `ask:analyze-screen` during a session instead of filing a
   standalone capture, and the composer's Capture control does the same;
   `saveScreenshot` keeps the deliberate standalone capture reachable. The
   supplied visual instruction ships, as do the source badges: a completed
   answer reports `Screen`, `Live call` + `Profile`, or `General`, read from
   `AskEvent.mode` rather than inferred, with an answer logged before that
   field existed reporting nothing at all. `Live call` and `Profile` are two
   badges though a context Ask always sends both, because P2 and P3 are
   expected to separate them.
3. **P2 — Compact Live Context Pack.** Cutoff-aware recent/relevant retrieval,
   intent routing for unambiguous call questions, explicit override, and
   measured payload/latency budgets.
4. **P3 — Explicit profile-history lookup.** Search session summaries and
   notes with evidence returned to the answer; never enable it implicitly.
5. **P4 — Evaluation.** A bilingual fixture suite covering code screenshots,
   visual tasks, a recent question, an ambiguous question, an absent answer,
   and confidential profiles. Evaluate relevance, leakage, latency, and
   whether the provider actually received image bytes.

## Backlog assessment

| Capability                                               | Existing record                                                                      | Status after this roadmap                                                         |
| -------------------------------------------------------- | ------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------- |
| Optional image part in `AskRequest` and provider payload | Ask implementation and `docs/superpowers/specs/2026-09-08-local-reasoning-design.md` | Plumbing exists; UI capture-to-Ask association is incomplete. P0.                 |
| Cloud reads screenshots; text-only local model refuses   | `docs/superpowers/specs/2026-09-08-local-reasoning-design.md`                        | Design already names this; real end-to-end proof is missing. P0/P4.               |
| Analyze screen as one action                             | `docs/specs/2026-09-04-local-models-research.md` identifies it as split/deferred     | Replaced by explicit Vision Ask design. P1.                                       |
| Ask about the latest question in a call                  | `docs/superpowers/specs/2026-09-07-ask-about-the-call-design.md`                     | Implemented narrow shortcut; Live rescue generalizes the useful context path. P2. |
| Search current profile notes                             | `searchProfileNotes` tool                                                            | Exists, but is not retrieval across live turns or prior session summaries. P2/P3. |
| Compact relevant context / automatic live rescue         | No local backlog entry found                                                         | New. P2.                                                                          |
| Explicit previous-call retrieval                         | No local backlog entry found                                                         | New. P3.                                                                          |

The historical execution plan refers to `07-backlog.md`, but that file is not
present in this repository. This roadmap is therefore the local backlog record
for these capabilities.

## Acceptance criteria

- A cloud Vision Ask receives a real image content part and can identify a
  visible code or UI problem in an integration fixture.
- A screenshot never appears under an unrelated Ask, regardless of time.
- A General Ask sends no transcript, notes, checklist, or history.
- A Live rescue sends only the bounded Context Pack and states uncertainty
  when the pack lacks the answer.
- A history lookup cannot happen without an explicit person action.
- A confidential profile never sends screenshot, transcript, or profile data
  to a cloud provider.

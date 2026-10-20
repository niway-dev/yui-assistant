# ADR 0032 — An interrupted answer is kept, and recorded as interrupted

- **Status:** accepted; implemented (answer-stream reliability PRs, see
  [`docs/progress.md`](https://github.com/csdev19/invisible-assistant/blob/f1b179aa46f89f0cd79d9130a8aebabaea537553/docs/progress.md#answer-stream-reliability-pr-5-interrupted-answers-are-kept-2026-10-13)). The product owner made the decision ("the text already
  shown is kept"). `ask-session.ts` now writes an `interrupted` outcome
  (`{ kind: "interrupted", phase: "answer", cause }`) holding the text that was
  on screen. Not verified live.
- **Date:** 2026-10-13
- **Spec:** `docs/specs/2026-10-13-answer-stream-reliability.md` (items D1, D7).
- **Amends:** the persistence contract in `apps/desktop/src/main/ai/ask-session.ts`'s
  module comment ("a partial or refused answer never becomes a completed durable
  event"), and the composer cleanup plan's decision 3 as documented on
  `AskEvent.outcome` in `packages/overlay-core/src/session-context.ts` ("An event
  with `outcome` always has `answer: \"\"`").

## Context

An Ask streams its answer into the panel as it is written. When the run ends before
the provider's `done` — the provider fails after some text, the 120 s overall
deadline fires, the session closes, or the person stops it — the app throws away
the text the person already read:

- `ask-session.ts:440` persists only when `finalText !== null`, so nothing with the
  partial text is written.
- `ask.ipc.ts:252-262` writes an outcome row with `answer: ""`.
- `ask-panel.tsx:310-330` removes the provisional row on `error`/`cancelled`, so
  the text disappears from the screen as soon as the terminal event arrives.

In a live call the person may already be repeating that text aloud. Losing it from
the screen, and from the session record, is worse than showing it with a clear
"this was cut off" marker.

## Decision

1. **The partial text is kept on screen and persisted.** When a run ends without a
   provider `done` after at least one text delta reached the person, main writes
   one `ask` event with `answer` set to exactly the text that was shown, and an
   `outcome` that says it was interrupted.
2. **Shape.** `AskOutcomeKind` gains `"interrupted"`. The outcome carries the cause:
   `outcome: { kind: "interrupted", phase: "answer", cause: "user" | "session-closed" | "timeout" | "error" }`.
   An outcome row with an empty `answer` keeps today's meaning (failed before any
   text). The `answer: ""` guarantee on `AskEvent.outcome` is narrowed to the
   kinds `error | refused | cancelled`.
3. **An interrupted answer is not a completed answer.** It gets no evidence
   snapshot and no `evidenceRef`, it is not offered **Explain**, and `runExplain`
   refuses a parent that has an `outcome`, whatever the renderer shows.
4. **It is visible as interrupted.** The thread bubble renders the text through
   the same Markdown renderer as a completed answer, followed by an
   "Answer interrupted" line naming the cause. Transcript export writes the text
   with the same label.

## Alternatives rejected

- **Discard the partial text (today's behaviour).** It keeps the "only completed
  answers are durable" rule simple, but the person loses text they already read,
  and a reload makes it look as if the app never answered.
- **Persist the partial text as an ordinary completed answer.** Simplest to build.
  Rejected because a later reader — the Answers tab, Explain, a transcript export,
  a future prompt that reuses earlier answers — would take a cut-off answer for a
  finished one. The difference has to be in the record.
- **A separate `interrupted: true` flag next to `outcome`.** Two fields that must
  agree. A new outcome kind keeps "is this an answer?" a single check
  (`outcome === undefined`), and an older renderer that does not know the kind
  falls through to its generic failure line rather than claiming success.
- **Keep the text on screen only, not on disk.** It fixes the blink but loses the
  text on reload, and the session record would still disagree with what the
  person saw.

## Consequences

- `event-log.ts`'s `ask` validator does not inspect `outcome`, so older logs and
  newer kinds both load; every reader that branches on `outcome` must handle
  `interrupted` (`ask-bubble.tsx`, `transcript-md.ts`, `answers-tab.tsx`,
  `thread-view.tsx`'s navigation filter, `panel.tsx`'s pending-row match).
- `ask-bubble.tsx`'s "completed" test changes from `answer.length > 0` to
  `answer.length > 0 && outcome === undefined`.
- A mid-stream Stop control becomes meaningful. Today the Cancel button exists
  only before the first text delta (`ask-bubble.tsx:149-187`), so a user-caused
  interruption is not reachable from the UI yet; the spec adds one.
- Session close must let the in-flight Ask write its interrupted row before the
  session's log is closed (spec item D7).

## Non-goals

- Resuming or continuing an interrupted answer.
- Explaining an interrupted answer (see open question in the spec).
- Changing how a refused or a never-started Ask is recorded.
- Explain's own streamed text: a failed explanation is still reported on its
  parent row and not persisted.

## Reopen when

- The owner wants Explain (or a "continue") on an interrupted answer.
- A consumer appears that feeds earlier answers back into a prompt, and needs a
  rule for interrupted ones.
- Interrupted rows turn out to be noise in practice (for example, most of them are
  a few words long), which would argue for a minimum length before keeping one.

## Amendment (2026-10-16): implemented

The "discarded on `origin/main` (337c062)" description in Context was true
only before the answer-stream PRs. Today `apps/desktop/src/main/ai/ask-session.ts`
persists an interrupted answer with its partial text and an `interrupted`
`AskOutcomeKind`.

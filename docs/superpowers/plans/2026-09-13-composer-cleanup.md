# Composer cleanup — durable attempt outcomes, in-thread status, attach-to-input

Date: 2026-09-13. Status: plan, agreed with the owner, not implemented.

## Why

The first live session after the Assist redesign (PRs #41–#44) showed a composer whose controls
promise more than they do. `Assist me` and `Analyze screen` work. Everything around a screenshot,
and everything that reports an exchange's progress or failure, does not:

- The composer's image button and the widget's **Capture** button both call
  `thread.captureScreenshot()`, which appends a standalone `screen` event. Nothing reads that event
  later. The screenshot has no purpose, and it renders full-width in the thread.
- A typed question never carries an image. `submit` in `ask-panel.tsx` sends `{ action: "ask" }`
  with no `imageRef`, although `resolveSourcePolicy` (`image: "optional"`) and `ask.ipc.ts`
  validation already accept one.
- While an Analyze screen streams, the pending row shows no image. `PendingAsk` has no `imageRef`
  and `ThreadTab` synthesizes the row without one. The person cannot see what was sent until the
  durable event lands. The image is a local reference already saved in the session folder; showing
  it costs nothing.
- The in-flight state is announced four times: input placeholder, "Asking…" button, the thread
  bubble, and a "Processing your question… / Cancel" block under the composer. The block is the
  footer movement the fixed panel viewport exists to prevent.
- A failed, refused or cancelled ask leaves no trace. `runAsk` writes an `ask` event only on
  `done`; the renderer's pending row vanishes at the next ask. Reopening the session shows a
  conversation where the attempt never happened.

The Assist design spec (`2026-09-11-assist-and-prompt-redesign-design.md`, "Out of scope")
deferred "manual image attachment with preview". This plan is that item. It also reverses one P1
decision of `docs/specs/2026-09-10-contextual-vision-ask-roadmap.md` ("`saveScreenshot` keeps the
deliberate standalone capture reachable"): during a session no control creates a standalone
`screen` event any more. The event kind, its IPC handler and its row renderer stay, because History
renders old sessions.

## Decisions (owner, 2026-09-13)

1. **Capture attaches; it does not ask.** Widget Capture opens the panel if it is hidden and
   leaves the screenshot as a chip in the composer, waiting for text. Analyze screen and Assist me
   open the panel if hidden and start at once.
2. **Failure and cancel restore the input.** The question text and the attached image return to
   the composer so the person can edit or resend without capturing again.
3. **Failed attempts are durable rows.** An ask that ends in `error`, `refused` or `cancelled`
   is written to the session log with that outcome, rendered in the thread with its state, and
   survives reopening the session. Cancelled is a state of its own, not an error.
4. **Human message on the row, technical detail in the log.** The row says what happened in
   plain words and which stage failed (capture, request, answer, save). The JSONL observability
   log already carries `askId` and `phase` for every failure; that is the technical record, and
   it never receives images or transcripts.
5. **The overlay stays inside a capture in "Visible" mode.** Capture-visible is a debug mode;
   in normal mode content protection keeps both windows out of every capture. No hiding of
   windows around a screenshot. Only the dead branch at `index.ts:739` (global capture shortcut
   outside a session, which returns `null` because there is no session folder) is deleted.

## Inventory

| #   | Where                                                                                                      | Problem                                                                                 | PR  |
| --- | ---------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------- | --- |
| 1   | `ask-session.ts` / `ask.ipc.ts`                                                                            | Only `done` writes an `ask` event; failures leave no row                                | 1   |
| 2   | `ask-panel.tsx` streaming notice                                                                           | "Processing… / Cancel" duplicated under the input                                       | 1   |
| 3   | Placeholder `ask.processing`, button `ask.asking`                                                          | Two more copies of the same state                                                       | 1   |
| 4   | `ask.toolCallNotice`, `ask.cancelled`, `ask.error`, `ask.refused`, `context-incomplete` block              | Exchange outcomes shown away from the exchange                                          | 1   |
| 5   | "Ask with my context"                                                                                      | Enabled with an empty input; click is a silent no-op                                    | 1   |
| 6   | `panel.tsx:160` landed check                                                                               | Matches the durable event by `question` + `answer`; a failed row has no answer to match | 1   |
| 7   | `ask-panel.tsx` `saveScreenshot`                                                                           | Image button appends an orphan `screen` event                                           | 2   |
| 8   | `widget-surface.tsx:76` `onCapture`                                                                        | Widget Capture appends the same orphan event                                            | 2   |
| 9   | `ask-panel.tsx` `submit`                                                                                   | A typed question never sends an image                                                   | 2   |
| 10  | `PendingAsk`, `thread-tab.tsx`                                                                             | No image on the pending row during Analyze screen                                       | 2   |
| 11  | Global `askAboutTheCall` / `captureScreenshot` relays in `index.ts`                                        | Do not show the panel when it is collapsed                                              | 2   |
| 12  | Recap `running` / `done` / `failed` / `cancelled` / `context-incomplete` notices                           | Same as item 4, for Recap                                                               | 2   |
| 13  | `ask.captureFailed` under the composer                                                                     | Belongs next to the attach control                                                      | 2   |
| 14  | `ask-panel.module.css` `.preview`; `thread.captureButton`, `thread.capturing`, `thread.captureUnavailable` | Dead style and strings from the old shell (verify references before deleting)           | 2   |
| 15  | `ask-panel.tsx` comment on `saveScreenshot`; `screenshot-thumbnail.tsx` doc comment                        | Claim Capture runs a Vision Ask / every `screen` event is a manual capture              | 2   |
| 16  | `index.ts:739`                                                                                             | Dead branch (decision 5)                                                                | 2   |

Out of scope, so it is not lost: the Checklist tab still says "coming soon" — a missing feature,
not a broken control.

## PR 1 — `feat/ask-attempt-outcomes`: every attempt is a row, and the row is the status

**1.1 Durable outcome.** `AskEvent` (`packages/overlay-core/src/session-context.ts`) gains
`outcome?: { kind: "error" | "refused" | "cancelled"; phase: "capture" | "request" | "answer" | "save"; message?: string }`.
An event with `outcome` has `answer: ""`, no `sources`, no `evidenceRef`. It is written once per
attempt by `ask.ipc.ts`'s `runAndBroadcast`, the one place that sees every terminal event for
every path (`runAsk`'s early `error`/`refused` yields, the provider stream, the abort, and the
defensive `catch`), and never for `action === "explain"` — a failed explain is already reported
on its parent row. `phase` is `request` for the pre-provider failures (missing profile, refusal,
"needs a screenshot"), `answer` for a provider error, timeout, no-terminal or cancel, `save`
when the success path's own `eventLog.append` throws. `message` is kept for `refused` (the
reason is what the person needs) and dropped for `error` (the provider text goes to the JSONL
log only, under the same `askId`). A session that ended mid-ask has no log to append to; that
append failure is logged and swallowed.

**1.2 Projection and consumers.** `AskThreadRow` passes `outcome` through. `AskBubble` renders a
row with `outcome` as: question, then a status line by kind (`thread.outcomeError`,
`thread.outcomeRefused` with the reason, `thread.outcomeCancelled`) with the stage in a second
line (`thread.outcomeStage.*`). No source badges, no Explain, not navigable (`answer.length > 0`
already excludes it). `AnswersTab` and the Answers badge count exclude rows with `outcome`.
`transcript-md.ts` writes them as a one-line note, not as an answer.

**1.3 The pending row owns the status.** `PendingAsk` gains `askId?: string` (from `useAsk`'s
resolved id, exposed on its state), `decision?: { pendingSegments: number; reason: string }` and
`searching: boolean` (tool call in progress). The pending `AskBubble` renders **Cancel** under
"Waiting for an answer…", "Searching your notes…" while `searching`, and the pending-speech
decision (keep waiting / answer with available context / cancel) when `decision` is set. `Panel`
receives `cancel` and `resolvePending` from the composer through the same imperative-ref pattern
as `explainRequestRef`. The landed check in `panel.tsx` matches by `askId` when both sides have
one, and falls back to the current `question` + `answer` match for events written before the id
existed.

**1.4 The composer goes quiet.** Delete the streaming notice, the `error` / `refused` /
`cancelled` / `context-incomplete` / `toolCallNotice` blocks. The input keeps its normal
placeholder and is disabled while asking; the primary button keeps "Ask", disabled. "Ask with my
context" is disabled when there is nothing to send. On a non-`done` terminal, the composer
restores the question text (decision 2; the image half arrives in PR 2). `ask.processing`,
`ask.asking`, `ask.toolCallNotice`, `ask.cancelled`, `ask.error`, `ask.refused` and the
`context-incomplete` strings move or go once unreferenced (`ask.captureFailed` and the recap
strings stay for PR 2).

## PR 2 — `feat/composer-attach`: the screenshot belongs to the question

**2.1 Attach button.** `ImagePlus` calls `thread.captureScreenshotForAsk()` (saves the PNG,
appends no event) and stores `{ imageRef }` as composer state. A chip renders **above the input
row**: a `ScreenshotImage` in `compact` mode, a "Screenshot attached" label and a remove (✕)
control. Attaching again replaces the chip. The `captureInFlight` guard covers attach too. A
failed capture shows `ask.captureFailed` in the chip slot.

**2.2 Send with the image.** Enter and **Ask** send `{ action: "ask", question, mode: "general", imageRef }`;
"Ask with my context" sends `mode: "context"`. Both are valid today, and the completed row then
shows the image and the `Screen` badge with no further work. **Analyze screen** with a chip uses
the chip instead of capturing again, and its title says so. **Assist me** is disabled while a
chip exists (validation forbids an image there); its title says why. Ask stays disabled with an
image and no text; the no-text visual path is Analyze screen. The chip moves into `inFlight`
when the ask starts; on `error` / `refused` / `cancelled` it returns to the composer together with
the text (decision 2); on `done` and on session end it is gone.

**2.3 Widget Capture attaches.** Main gains `ask:attach-screenshot`, relayed to the panel window
the way `ask:analyze-screen` is. The composer subscribes and runs 2.1. `widget-surface.tsx`'s
`onCapture` calls the new preload method. Main shows the panel before relaying `attach`,
`analyze-screen` and `about-the-call` when it is hidden (decision 1). The comments in item 15 are
rewritten. The dead branch in item 16 is deleted.

**2.4 Pending row carries the image.** `PendingAsk` gains `imageRef?: string`; `ThreadTab` puts
it on the synthesized event, so `AskBubble` renders `attachedScreenshot` while the answer
streams — for Analyze screen and an attached Ask alike.

**2.5 Recap status in the thread.** Recap progress and outcome render as a transient `recap` row
at the end of the thread (`ThreadTab` synthesizes it from `useRecap`'s state). The durable
`RecapCard` replaces it on `done`; its `context-incomplete` keeps wait / cancel only. The recap
notices under the composer go, then the dead style and strings in item 14 after a reference
check.

## Deferred idea — follow-ups keep context

Each Ask is stateless (`ask-session.ts` sends no earlier exchanges), so "and what about AFP?"
after an Analyze screen knows nothing about that analysis. The idea is to send the last N
exchanges, with an earlier Analyze screen's `imageRef`, on a follow-up. It changes what the
source policy sends to the model, so it needs its own spec first. Not part of either PR.

## Verification

- PR 1 unit: `ask.ipc.test.ts` (or `ask-session.test.ts`, wherever the outcome write lands) —
  one outcome event per failed/refused/cancelled attempt, none for explain, none on `done`,
  correct `phase`, `message` only for `refused`. `thread-view.ts` projection passes `outcome`.
  `ask-bubble.test.tsx` — outcome rows, Cancel, searching, decision controls on the pending row.
  `panel.test.tsx` — landed by `askId`; nothing under the composer while streaming; text restored
  on failure. `answers-tab.test.tsx` — failed rows excluded. `transcript-md.test.ts` — one-line
  note.
- PR 2 unit: `ask-panel.test.tsx` — attach, replace, remove, send with image (both modes),
  Analyze screen reuses the chip, Assist me disabled with a chip, chip restored on failure.
  `thread-tab.test.tsx` — pending row carries `imageRef`, transient recap row.
  `panel.test.tsx` — `ask:attach-screenshot` reaches the composer. Main: relays show the panel.
- `bun run verify` in `apps/desktop` for each PR.
- Manual after PR 2: attach → type "how much do I pay in AFP?" → the answer is about the
  spreadsheet and the row shows the image plus the `Screen` badge. Widget Capture with the panel
  collapsed → the panel opens with the chip. Analyze screen → the image is visible while the
  answer streams. Cancel from the bubble → a `Cancelled` row stays, text and image are back in
  the input. Kill the network, ask → an error row with the stage, the input restored. Reopen the
  session in History → both rows are there. Recap → progress in the thread, nothing under the
  input.

# Answer stream reliability — design spec

- **Status:** implemented on `main` (2026-10-13), PRs 1-8 of the plan, recorded in
  the archived progress log under "Answer stream reliability, [PR 1](https://github.com/csdev19/invisible-assistant/blob/f1b179aa46f89f0cd79d9130a8aebabaea537553/docs/progress.md#answer-stream-reliability-pr-1-abort-reaches-the-network-2026-10-13)" to "[PR 8](https://github.com/csdev19/invisible-assistant/blob/f1b179aa46f89f0cd79d9130a8aebabaea537553/docs/progress.md#answer-stream-reliability-pr-8-render-cost-of-a-streamed-answer-2026-10-13)". **Not verified live:**
  the progress entries record tests and gates, not a manual session. ADRs 0032, 0033 and 0034
  are the decisions this created. The body below is the original design (written as "proposed,
  no code changed"). Original status: proposed, awaiting the product owner.
- **Date:** 2026-10-13
- **Baseline:** `origin/main` at `337c062`. Every `file:line` below was re-read at
  that commit. "Confirmed" means read in the code; "plausible" means the mechanism
  is in the code but the trigger was not reproduced.
- **ADRs created:** [0032](../adr/0032-interrupted-answers-are-kept.md),
  [0033](../adr/0033-ask-terminal-event-after-persistence.md),
  [0034](../adr/0034-provider-stream-terminal-contract.md) (all proposed).
- **Sibling spec:** token/usage accounting and thinking-time budgets live in
  [the thinking-models spec](2026-10-13-thinking-models-and-timing.md); transcription
  health lives in [the transcription spec](2026-10-13-transcription-reliability.md).
  This spec only references them.

## Summary

An Ask streams an answer from a cloud provider (Gemini, OpenAI or Anthropic, with
a same-provider model chain) or a local model, through `main` to the panel. The
stream works on the happy path, but its edges leak: a Gemini request ignores
Cancel, a fallback records the wrong model, an empty or blocked answer is saved as
a completed one and shows "Waiting for an answer…" forever, one Ask can end with
two terminal events and two rows, an answer can vanish after it was shown, and a
stale run can stream into the next Ask.

This spec fixes those edges around six invariants: **one terminal event per Ask,
nothing after it, the final text equals what was shown, abort stops the network
and the UI promptly, the recorded model is the one that answered, and no raw
provider error reaches the UI.** It also bakes in the owner's decision that an
interrupted answer is kept, persisted and labelled.

## Decisions

| #   | Decision                                                                                                                                                                          | Why                                                                                                                | ADR                                                 |
| --- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------- |
| D1  | Abort reaches the network: Gemini gets `abortSignal`, every deadline/chain wait races the abort, every early exit aborts its attempt, and no adapter yields `done` after an abort | Cancel today waits up to 20 s on Gemini and leaves abandoned attempts running                                      | 0034 (terminal-after-abort rule); otherwise none    |
| D2  | `done` carries `model`; evidence, explanation and recap record `done.model`                                                                                                       | The chain can answer from another model; the record must name it (ADR-0030)                                        | **0034**                                            |
| D3  | Empty completion = `error` (`empty`, retryable in the same provider; `blocked`, not retryable); truncation with text = `done` + `length` everywhere                               | Empty `done` is persisted as an answer and never renders; Anthropic truncation is shown as an outage               | **0034**                                            |
| D4  | Tool-turn texts are joined by a paragraph break, emitted as a delta                                                                                                               | "Let me check.The answer…" today; the separator must also be in the deltas so `done.text` equals what was shown    | none                                                |
| D5  | Main latches one terminal per `askId`, writes one row per `askId`, and broadcasting never throws                                                                                  | Second terminal, duplicate rows and an unhandled rejection are all reachable today                                 | **0033**                                            |
| D6  | The terminal is sent after the record is written; an Ask writes through the log of its own session                                                                                | A cancel between `done` and the write loses an answer the person saw; a late write can land in the next session    | **0033**                                            |
| D7  | An interrupted answer keeps its text on screen and on disk as `outcome.kind: "interrupted"`; no Explain; a Stop control while streaming                                           | Owner decision; today the text vanishes and there is no way to stop mid-answer                                     | **0032**                                            |
| D8  | The renderer tags each Ask with a local run token; stale runs are cancelled, events after a terminal are ignored, the widget follows one `askId`                                  | A cancel-then-re-ask can stream run #1 into Ask #2; late events flip the widget                                    | none                                                |
| D9  | Only friendly, product-owned sentences reach the UI; classifiers match codes, not words anywhere in the message                                                                   | Local errors and IPC exceptions reach the Explain failure slot raw; a `400` mentioning "quota" triggers a fallback | none (applies ADR-0027)                             |
| D10 | The digest's provider call gets a signal and the shared deadlines                                                                                                                 | It is the one provider call with neither                                                                           | none (budget values: thinking spec)                 |
| D11 | Batch deltas in main (~50 ms), send deltas only to the panel, measure before memoising Markdown blocks                                                                            | Every delta re-renders the thread and re-parses the whole answer                                                   | none                                                |
| D12 | `ProviderRequest.traceId` puts the `askId` on chain and adapter log records; `provider.answered_by` is logged on every terminal after a fallback                                  | A fallback record cannot be tied to its Ask                                                                        | **0034** (reverses ADR-0027's correlation non-goal) |

## Open questions for the owner

1. **A Stop button while the answer streams.** Today Cancel exists only before the
   first word (`ask-bubble.tsx:149-187` renders it in the not-yet-completed branch
   only). Without a Stop control, "the person cancels mid-stream" (your decision)
   can only happen through session close. Proposal: show **Stop** on the streaming
   row. OK?
2. **Explain on an interrupted answer.** Proposal: not offered, and `runExplain`
   refuses it server-side. Should a later "continue" or "explain anyway" exist?
3. **Explain on a truncated (`length`) answer.** Proposal: it is a completed
   answer with a "cut off at the length limit" note, and Explain is offered.
   Agree, or treat it like interrupted?
4. **Interrupted answers in the Answers tab.** Proposal: listed, with the same
   "Interrupted" label as in the thread. The alternative is to keep the Answers
   tab for completed answers only.
5. **Retrying an empty answer.** Proposal: an empty completion with no stated
   reason moves to the next model of the same provider; a stated block does not.
   The audit's first proposal retried both. Agree with the split?
6. **Session close during an answer.** Proposal: closing waits up to 1 s for the
   in-flight Ask to write its interrupted row, then closes anyway. Acceptable
   delay?
7. **Save failure after a full answer.** Proposal: the text stays on screen with
   "This answer could not be saved", and nothing is written (the log is what
   failed). Acceptable, given it is lost on reload?
8. **Billing on cancel.** Google's SDK documents that `abortSignal` "will not
   cancel the request in the service. You will still be charged"
   (`@google/genai@2.21.0` `genai.d.ts:1575-1581`). D1 stops the connection and
   the UI; it may not stop the bill. Accept as a known limit?

### Owner answers (2026-10-13)

These settle the open questions above; where they differ from a proposal in the
detail sections, the answer wins.

- **Stop while streaming:** yes, add it (D7).
- **Cancel and billing:** accepted that the provider may still bill an aborted
  request. What matters is that Cancel frees the Ask immediately, so the next
  question can start without waiting for the abandoned one.
- **Cut-off (`length`) answer:** keep and show what arrived, as a completed answer
  with a note; Explain stays available.
- **New, from live use:** a typed question is sent in `general` mode by default
  (`ask-panel.tsx:180,396,419`), so it gets no transcript and answers "I can't see
  the conversation". Only the small "Ask with my context" link sends the
  transcript. The default becomes `context`; `general` stays reachable as the
  secondary action. Shipped as its own small PR, ahead of this spec's order.
- Remaining questions take the recommendation written in this spec.

## Out of scope

- The confidential-profile feature, entirely.
- Token/usage accounting and thinking budgets — the thinking-models spec. D10 only
  wires a signal and a deadline; the deadline values are that spec's.
- Cross-provider fallback (the chosen provider is always used) and fallback to
  local reasoning.
- Retry/backoff of a failed model beyond the existing chain.
- Prompt caching (ADR-0007); nothing here changes the stable prefix.
- Recap's own UI. Recap already has a single terminal and a deadline
  (`recap-session.ts:179-208`); it only picks up D2.

---

## 1. Current behaviour (evidence)

### 1.1 The pipeline

```
renderer use-ask.ask()
  -> ask:ask (invoke) -> ask.ipc.ts runAndBroadcast          [ask.ipc.ts:210-282]
       -> runAsk (ask-session.ts)                             [ask-session.ts:151-499]
            -> runProviderStream: run controller + withDeadlines [provider-stream.ts:77-147]
                 -> ProviderPort.sendToProvider
                      -> coalesceModels (model chain)          [chat-provider.ts:261-323]
                           -> runChat (TanStack chat())        [chat-provider.ts:156-244]
                                -> adapter.chatStream (Gemini own / OpenAI / Anthropic official)
       <- every event broadcast on ask:chunk to every window  [ask.ipc.ts:173-177]
  <- use-ask applyAskEvent -> AskPanel effect -> Panel pendingAsk -> ThreadView -> AskBubble -> AnswerMarkdown
```

### 1.2 Findings, re-verified

| #   | Finding                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | Status                                                                                                                                                                 | Evidence                                                                                                                                                                     |
| --- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| F1  | Gemini never receives the abort signal. `chat()` passes `request: { signal }` to the adapter (`@tanstack/ai@0.64.1` `dist/esm/activities/chat/index.js:559,570`), but `GeminiTextAdapter.chatStream` calls `generateContentStream` without `config.abortSignal`. `chat()` checks cancellation only after the next chunk arrives (`index.js:570`).                                                                                                                                                                                        | Confirmed                                                                                                                                                              | `gemini-text-adapter.ts:300-310` (the audit's 296-300 has shifted)                                                                                                           |
| F2  | `withDeadlines` races `next()` against its timer only, not the abort. Abort is checked before and after the race. With a provider that does not honour abort, a cancel is seen at the next chunk or at the 20 s first-chunk deadline.                                                                                                                                                                                                                                                                                                    | Confirmed                                                                                                                                                              | `ask-deadlines.ts:105-115`                                                                                                                                                   |
| F3  | `withinBudget` (the chain's per-model wait) also races only the timer.                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | Confirmed                                                                                                                                                              | `chat-provider.ts:44-59`                                                                                                                                                     |
| F4  | `coalesceModels` does not abort the live attempt or return its iterator when its own consumer stops early; its `finally` only removes the listener. `runProviderStream`'s `finally` does not abort `runController`. `withDeadlines`' `iterator.return()` on a generator that is suspended in `await` is queued, not immediate, so only an abort actually stops it.                                                                                                                                                                       | Confirmed                                                                                                                                                              | `chat-provider.ts:319-321`; `provider-stream.ts:142-146`; `ask-deadlines.ts:126-133`                                                                                         |
| F5  | After a "slow" give-up the chain aborts that attempt (`controller.abort()`), which on Gemini does nothing (F1), so the abandoned request keeps streaming in the background while the next model runs.                                                                                                                                                                                                                                                                                                                                    | Confirmed (mechanism)                                                                                                                                                  | `chat-provider.ts:286-290`                                                                                                                                                   |
| F6  | `runChat` yields `done` with the partial text when `chat()` ends silently after an abort (it emits no `RUN_ERROR` on cancel). `withDeadlines` happens to drop it (`ask-deadlines.ts:113`).                                                                                                                                                                                                                                                                                                                                               | Confirmed                                                                                                                                                              | `chat-provider.ts:238-243`                                                                                                                                                   |
| F7  | The model that answered is not recorded. Evidence `modelId` (`ask-session.ts:470`), `explanation.modelId` (`:727`) and `recap.modelId` (`recap-session.ts:242`) use the requested model. `done` has no model field (`provider-port.ts:83`). `provider.answered_by` is logged only on `done` (`chat-provider.ts:311-315`).                                                                                                                                                                                                                | Confirmed                                                                                                                                                              | as cited                                                                                                                                                                     |
| F8  | An empty `done` is persisted as a completed answer: the only check is `finalText !== null`. The bubble treats `answer === ""` with no `outcome` as pending, so the row reads "Waiting for an answer…" forever, including after reload.                                                                                                                                                                                                                                                                                                   | Confirmed                                                                                                                                                              | `ask-session.ts:440`; `ask-bubble.tsx:99,149-156`                                                                                                                            |
| F9  | Sources of an empty `done`: Gemini `SAFETY` and similar finish reasons map to `RUN_FINISHED stop` with no text; a blocked prompt has no candidates, so no `RUN_FINISHED` at all, and `runChat` still yields `done ""`. Anthropic `refusal` falls into the adapter's default `RUN_FINISHED stop`.                                                                                                                                                                                                                                         | Confirmed                                                                                                                                                              | `gemini-text-adapter.ts:431-465`; `@tanstack/ai-anthropic@0.19.4` `adapters/text.js` `message_delta` switch                                                                  |
| F10 | Gemini `MAX_TOKENS` becomes `finishReason: "stop"` (only `tool_calls` vs `stop` is distinguished). Anthropic `max_tokens` becomes `RUN_ERROR` with `code: "max_tokens"`; `classifyAnthropicError` returns `other`; the person sees "Anthropic is unavailable right now" after a long answer, and the text is discarded. The Anthropic default `max_tokens` is the model's output ceiling (64 000 for an unknown id), so this is rare for a live answer.                                                                                  | Confirmed (mapping); rarity plausible                                                                                                                                  | `gemini-text-adapter.ts:462`; `anthropic-provider.ts:42-50`; `@tanstack/ai-anthropic` `adapters/text.js` `case "max_tokens"`, `model-meta.js` `getAnthropicDefaultMaxTokens` |
| F11 | `runAndBroadcast`: a throwing `webContents.send` inside the `catch` escapes the un-awaited promise (unhandled rejection, no outcome row). A save failure after `done` broadcasts a second terminal `error`; the panel then swaps the answer for a `save` outcome row. A thrown `thread:event-appended` send after a _successful_ append also lands in the `catch`, so the same `askId` gets a completed row and an outcome row.                                                                                                          | Mechanism confirmed; the destroyed-window trigger is plausible (`getAllWindows()` excludes destroyed windows, a crashed/destroyed `webContents` is the remaining case) | `ask.ipc.ts:173-177,194-202,225-238,252-270,280`                                                                                                                             |
| F12 | `use-ask` has no terminal guard: any later event for the active `askId` is applied, including `error` after `done`.                                                                                                                                                                                                                                                                                                                                                                                                                      | Confirmed                                                                                                                                                              | `use-ask.ts:146-153,46-78`                                                                                                                                                   |
| F13 | `done` is yielded before persistence. A cancel or session close during `writeEvidence`/`append` makes `:440`'s `!signal.aborted` skip the write, and `outcomeFor(done)` is `null`, so **no row at all** is written for an answer the person saw.                                                                                                                                                                                                                                                                                         | Confirmed                                                                                                                                                              | `ask-session.ts:414,440,466-497`; `ask.ipc.ts:42-59`                                                                                                                         |
| F14 | _(new)_ The Ask's `eventLog` re-resolves the current session on every call. A late write after a session close goes to "no session" (throws) or, if another session started meanwhile, into the wrong session.                                                                                                                                                                                                                                                                                                                           | Confirmed (mechanism)                                                                                                                                                  | `session-manager.ts:521-536`                                                                                                                                                 |
| F15 | Renderer stale run: `cancel()` before `ask:ask` resolves sets `cancelRequested`; a quick re-ask resets it at `use-ask.ts:177`; run #1's `.then` then adopts its `askId` as active and is never cancelled, so its events apply to Ask #2's state until #2's id arrives.                                                                                                                                                                                                                                                                   | Confirmed                                                                                                                                                              | `use-ask.ts:176-218,245-257`                                                                                                                                                 |
| F16 | The widget folds every `ask:chunk` from any `askId`; a late `cancelled` from a previous run sets `idle` while a new one streams.                                                                                                                                                                                                                                                                                                                                                                                                         | Confirmed                                                                                                                                                              | `use-ask-widget-status.ts:65-70`                                                                                                                                             |
| F17 | Tool turns: `runChat` concatenates each turn's text with no separator.                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | Confirmed                                                                                                                                                              | `chat-provider.ts:195-202`                                                                                                                                                   |
| F18 | The digest calls the provider with no signal and no deadline.                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | Confirmed                                                                                                                                                              | `packages/overlay-core/src/digest.ts:177-183`                                                                                                                                |
| F19 | Raw errors to the UI. Local provider errors carry raw text (`local-provider.ts:72,83,106,120`; `local-reasoning.ts:69-73`). They reach the person through the Explain failure slot (`ask-panel.tsx:322-328` -> `ask-bubble.tsx:197-200`). `ask.ipc.ts:236` and `use-ask.ts:230` also put `error.message` into renderer state. **Narrower than the audit stated:** a normal Ask's failure row renders only the generic `thread.outcomeError` (`ask-bubble.tsx:133-148`); the raw text is visible only when the failed run was an Explain. | Confirmed                                                                                                                                                              | as cited                                                                                                                                                                     |
| F20 | Classifiers match words anywhere: OpenAI `quota`, `timeout`, `not found`, `\b50[0234]\b`; Anthropic `\b(500\|…)\b`, `api_error`. A `400` whose message mentions any of them is read as a model failure and moves the chain.                                                                                                                                                                                                                                                                                                              | Confirmed                                                                                                                                                              | `openai-provider.ts:41-47`; `anthropic-provider.ts:42-50`                                                                                                                    |
| F21 | Render cost per delta: `setState` (`use-ask.ts:150`) -> AskPanel effect (`ask-panel.tsx:275-342`) -> `Panel.setPendingAsk` (`panel.tsx:118-136`) -> thread re-render -> `AnswerMarkdown` re-parses the whole text (memoised on `text`, which changes every delta: `answer-markdown.tsx:47-50`). Each delta is sent to every window (`ask.ipc.ts:173-177`).                                                                                                                                                                               | Confirmed (path); cost not measured                                                                                                                                    | as cited                                                                                                                                                                     |
| F22 | `provider.fallback` lacks `askId`; `provider.answered_by` is not logged when the run ends in an error after a fallback.                                                                                                                                                                                                                                                                                                                                                                                                                  | Confirmed                                                                                                                                                              | `chat-provider.ts:289,306,311-315`                                                                                                                                           |
| F23 | _(new)_ Once text is streaming there is no user Stop control (see open question 1).                                                                                                                                                                                                                                                                                                                                                                                                                                                      | Confirmed                                                                                                                                                              | `ask-bubble.tsx:149-187`                                                                                                                                                     |

### 1.3 What already behaves well

- `local-provider.ts` honours the port: it passes the signal to `fetch`, returns
  silently once aborted, reports mid-stream SSE errors as `error`, and maps
  `length`. It is the reference for D1/D3.
- `runProviderStream` already guarantees at most one _synthesised_ terminal and
  cleans its listener on every exit path.
- `recap-session.ts` already treats an empty chunk as a failure.

## 2. Target behaviour

From the person's side:

- **Stop** stops at once: the row shows the text so far, labelled "Answer
  stopped", and the network request is closed within one event-loop turn of the
  click (Gemini included).
- A provider failure or a timeout **after** text keeps the text, labelled
  "Answer interrupted — the model stopped responding" (or similar).
- A provider that refuses or returns nothing never shows "Waiting for an answer…"
  after the run ends; it shows a friendly failure on the row.
- A long answer cut by the length limit is kept, with a "cut off" note.
- One Ask is one row, forever, and what was on screen is what is on disk.
- Error text is always a sentence the product wrote.

From the record's side: the `ask` event, the evidence snapshot, the explanation
and the recap name the model that actually produced the text.

## 3. Design per item

### D1 — Abort reaches the network and the UI (F1–F6)

**Changes.**

1. `GeminiTextAdapter.chatStream` passes `abortSignal: options.request?.signal`
   in `config` (`GenerateContentConfig.abortSignal`, `genai.d.ts:5574`), checks
   `signal.aborted` between chunks in `processStream`, and on an abort-caused
   exception yields nothing (no `RUN_ERROR`, no `logError`).
2. `withDeadlines` adds a third racer: a promise that resolves when
   `options.signal` aborts. On abort it returns at once and its `finally` calls
   `iterator.return()`.
3. `withinBudget` races the caller's abort too.
4. `coalesceModels`' `finally` aborts the attempt's controller and calls
   `iterator.return()` (both safe after a normal finish), so a consumer that stops
   early stops the attempt.
5. `runProviderStream`'s `finally` aborts `runController`.
6. `runChat` checks `signal?.aborted` after its loop and returns without a
   terminal (ADR-0034 D2).

**Options considered.**

- _A. Fix every layer (recommended)._ Each layer stops on its own; no layer relies
  on another to mask it. Strongest argument against: five small changes in four
  files for one symptom.
- _B. Only pass `abortSignal` to Gemini._ Fixes the visible delay, but leaves the
  early-exit leaks (F4) and the `done`-after-abort contract break (F6), each of
  which bites the next provider that is added. Against: cheapest, and it fixes
  what the owner can see today.
- _C. Only race abort in `withDeadlines`._ The UI becomes prompt, but the request
  keeps running and billing in the background. Against: hides the problem.

State of the art: Vercel AI SDK's `stop()` aborts the underlying fetch and its
`onFinish` reports `isAbort` (ai-sdk.dev "Stopping streams"); OpenAI's and
Anthropic's SDKs take an `AbortSignal` per request. All of them treat "aborted"
as its own ending, not as success. Caveat: Google documents that its client-side
abort does not cancel server-side billing (open question 8).

### D2 — The recorded model is the one that answered (F7)

`done` gains `model: string`; `error` gains `model?: string`. `runChat` stamps
`adapter.model`; `local-provider.ts` stamps `request.model`. `ask-session.ts`
captures `done.model` and writes it to the evidence snapshot; `runExplain` writes
it to `explanation.modelId`; `recap-session.ts` writes the last chunk's
`done.model`. The `ask` event gains optional `modelId` for completed and
interrupted rows (an interrupted row has no evidence snapshot to carry it).

Options (detail in ADR-0034): `model` on `done` (recommended); an `attempt`
event per switch (against: it would disarm the first-chunk deadline and every
consumer must track state); a callback option (against: invisible to
`collectProviderResponse`, forgettable).

Against the recommendation as a whole: it changes the port shape, which touches
every test that builds a `done` event.

### D3 — Empty, blocked and truncated completions (F8–F10)

**Rules (ADR-0034 D3).**

| Provider says                                                                                                                                                                                        | Text yielded? | Result                                                                                                            |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------- | ----------------------------------------------------------------------------------------------------------------- |
| Normal stop                                                                                                                                                                                          | yes           | `done`, `finishReason: "stop"`                                                                                    |
| Length limit (Gemini `MAX_TOKENS`, Anthropic `max_tokens`, local `length`; OpenAI's `incomplete` / `max_output_tokens` mapping in `@tanstack/ai-openai@0.26.0` was **not verified** — check in PR 4) | yes           | `done`, `finishReason: "length"`                                                                                  |
| Length limit                                                                                                                                                                                         | no            | `error`, kind `empty` (retryable); likely thinking consumed the budget — the thinking spec owns the budget        |
| Stated block (Gemini `SAFETY`, `PROHIBITED_CONTENT`, `RECITATION`, `promptFeedback.blockReason`)                                                                                                     | no            | `error`, kind `blocked`, not retryable, "The provider declined to answer this request."                           |
| Stated block                                                                                                                                                                                         | yes           | `done` with the text, `finishReason: "stop"`; logged as `provider.blocked_mid_answer`                             |
| Nothing, no reason (incl. Anthropic `refusal` — see ADR-0034 known limit)                                                                                                                            | no            | `error`, kind `empty`, retryable within the same provider; last model: "The model returned no answer. Try again." |

Where: Gemini's adapter maps finish reasons and prompt feedback into
`RUN_FINISHED`/`RUN_ERROR` with a `code` and sets `lastFailure`; `runChat` turns
"loop drained, no text, no tool call, not aborted" into `onRunError("…", "empty")`
and maps a `RUN_ERROR` with `code === "max_tokens"` plus text into
`done/length`. `ModelFailureKind` gains `empty` (retryable) and `blocked` (not).
As a last line, `ask-session.ts` refuses to persist `done` with empty text and
yields a friendly `error` instead, so a future adapter cannot reintroduce F8.

UI for `length`: completed answer, plus a one-line note "Cut off at the model's
length limit." The `ask` event gains optional `finishReason: "length"`.

Options:

- _A. Split by stated reason (recommended)._ Against: needs per-provider mapping,
  and Anthropic refusal cannot be told apart yet.
- _B. Every empty completion is retryable (audit's first proposal)._ Simple.
  Against: a safety block is re-sent to two more models, billed, and adds seconds
  to a live answer for an expected identical result.
- _C. Never retry an empty completion._ Against: a transient empty response on a
  saturated model then costs the person the answer, the exact case the chain
  exists for.

### D4 — Tool-turn separator (F17)

`runChat` tracks turns (`RUN_STARTED` after a `RUN_FINISHED`, or a new
`TEXT_MESSAGE_START` when text already accumulated). Before the first delta of a
later turn, if the accumulated text does not already end in a blank line, it
yields a `text-delta` of `"\n\n"` and appends the same to `accumulatedText`.

Options: separator delta (recommended; against: a preamble like "Let me check."
stays visible); drop the preamble (against: it was already shown, so `done.text`
would differ from the screen — violates I3); render tool turns as separate blocks
(against: needs a new event type across the port for a cosmetic gain).

### D5 — One terminal and one row per Ask, in main (F11, F12)

`runAndBroadcast` gets a small per-run state: `terminalSent`, `rowWritten`.

- `broadcastChunk` iterates windows, skips `isDestroyed()` windows and
  `webContents`, and wraps each `send` in `try/catch` that logs once per run. It
  cannot throw.
- The first terminal is broadcast and latched; any later one is logged as
  `ask.extra_terminal` and dropped.
- The `catch` never broadcasts if a terminal was already sent; it writes an
  outcome row only if no row was written.
- The `thread:event-appended` broadcast in the wrapping `eventLog` uses the same
  safe broadcast, so a send failure after a successful append cannot reach the
  `catch`.
- `runAndBroadcast` is awaited by nothing, so its body ends in a final
  `.catch(logError)` as a backstop.

The renderer adds a terminal guard in `use-ask.ts` (D8) as a second line.

Options and rejection reasons: ADR-0033.

### D6 — Persist before the terminal; write to the Ask's own session (F13, F14)

`runAsk`, after the provider loop:

1. Provider `done` with text -> write evidence (`modelId: done.model`) -> append
   the completed row -> yield `done`.
2. Interrupted with text (D7) -> append the interrupted row -> yield the terminal
   (`cancelled` or `error`).
3. Any failure before text -> yield the terminal; `runAndBroadcast` writes the
   outcome row as today.
4. Append throws -> yield `error` with phase `save`; never a `done` first.

The deltas are yielded live as today; only the terminal waits. A user abort that
arrives after the provider's `done` is ignored for persistence. A session-close
abort after `done` still writes, but through the session handle captured at
start (below), so it lands in the right session or fails cleanly.

Session binding: `SessionManager` exposes `eventLogFor(sessionId)` (or the Ask
captures `getCurrentSessionId()` at start and passes it to a scoped log); the
`ask` IPC builds the Ask's deps with that handle.

Session close: `abortAll()` returns a promise that resolves when every in-flight
`runAndBroadcast` has finished, and `onClosing` (`index.ts:775-779`) awaits it
with a 1 s cap (open question 6) before stopping transcription and closing.

Options: persist-then-terminal (recommended; against: holds `done` for a disk
write, a few ms locally); `done` then a `saved` event (against: two events to
reconcile, a window of false success); renderer-only guard (against: leaves lost
and duplicate rows in main).

### D7 — Interrupted answers are kept (owner decision; F23)

Shape and rules: ADR-0032. Summary:

- Condition: the run ends without provider `done`, and at least one text delta
  was yielded to the person. Causes: `user` (Stop), `session-closed`, `timeout`
  (overall deadline), `error` (provider error after text — the chain never
  retries after text, `chat-provider.ts:293-310`).
- Row: `{ kind: "ask", askId, action, question, answer: <text shown>,
  modelId?: <model of the attempt>, outcome: { kind: "interrupted", phase:
  "answer", cause } }`. No `evidenceRef`, no `sources`.
- Text equality: `ask-session.ts` accumulates the deltas it yields (the same
  strings the renderer applies), so the stored text equals the shown text by
  construction.
- Renderer: `ask-bubble.tsx` renders `AnswerMarkdown` plus a status line
  `thread.outcomeInterrupted.<cause>`; no Explain, no source badges, not
  navigable as a completed answer (or navigable — implementer's choice, tested
  either way). `ask-panel.tsx`'s default branch keeps the provisional row (as
  settled) when `state.text` is non-empty instead of dropping it, and does not
  restore the question into the input. `panel.tsx` replaces it when the row with
  the same `askId` lands (already its rule).
- Stop: the streaming row shows **Stop** (`ask.stopRun`), wired to the existing
  `cancel()`.
- Explain guard in main: `runExplain` refuses a parent with `outcome`.
- Exports: `transcript-md.ts` writes `**A (interrupted)**: <text>`; Answers tab per
  open question 4.

Options: ADR-0032 (discard; persist as completed; separate flag; screen-only).

### D8 — Renderer run identity (F12, F15, F16)

`use-ask.ts`:

- Each `ask()` call increments a `runSeq` ref and captures `seq`. Its `.then`
  checks `seq === runSeq.current`; if not, the run was superseded, and it calls
  `ask.cancel(askId)` and returns without touching state. `cancelRequested`
  becomes "cancel requested for `seq`", so a re-ask cannot clear it for the old run.
- A `terminalSeen` set (or a single `terminalFor` id) drops every event for an
  `askId` after its first terminal.
- The `.catch` uses a friendly message key, not `error.message` (D9).

`use-ask-widget-status.ts`: tracks `currentAskId`. A non-terminal event sets it;
a terminal event changes status only when its `askId === currentAskId`. With D11,
the widget only receives the events it needs.

Options: run token in the hook (recommended; against: more refs in an already
ref-heavy hook); main rejects a second concurrent Ask per window (against: Explain
and an Ask can legitimately overlap across rows later, and it does not fix the
widget); an `AbortController` per call that also aborts the IPC promise (against:
`ipcRenderer.invoke` cannot be aborted, so it reduces to the token anyway).

### D9 — Only friendly errors reach the UI (F19, F20)

- `local-provider.ts` and `local-reasoning.ts` log the raw error
  (`logError("local.chatStream", …)`) and yield a product sentence from a small
  mapper: model not verified, model cannot read images (already friendly), server
  failed to start, server returned an error, connection lost.
- `ask.ipc.ts`'s `catch` broadcasts a fixed `ASK_UNEXPECTED_MESSAGE`; the raw
  error is already logged at `:235`.
- `use-ask.ts`'s `.catch` sets `message` to a translated `ask.requestFailed`.
- Classifiers read structured fields first: the adapter `code`/HTTP status for
  OpenAI and Anthropic (`RUN_ERROR.code`), then error-type tokens
  (`rate_limit_error`, `overloaded_error`, `model_not_found`, `insufficient_quota`)
  — never bare words (`quota`, `timeout`, `not found`) or bare numbers in prose.
  A `400`/`invalid_request_error` is always `other`.
- A unit test per provider asserts that every string the provider can yield in
  `error.message` is in its friendly list (a closed set), which is the testable
  form of I6.

Options: closed-set friendly messages per provider (recommended; against: one
more mapping to maintain per provider); a single generic sentence for all failures
(against: loses the actionable ones — bad key, quota, retired model); show the
raw text in a "details" disclosure (against: ADR-0027 rejected raw text on the
row; Settings → Test remains the diagnostic surface).

### D10 — Digest stream: abort and deadline (F18)

`generateDigest`/`runDigest` accept an `AbortSignal` (session manager owns one per
detached digest run and aborts it on app quit). The provider call goes through
the same deadline wrapper as Ask, moved or re-exported so `overlay-core` can use
it without importing from the desktop app (`withDeadlines` is pure and can move
to `overlay-core`). `collectProviderResponse` gains an optional `signal` and
returns/throws `cancelled` instead of "stream ended without a terminal" when
aborted. The **values** (how long a digest may think) come from the thinking
spec; this spec only requires that a value exists.

Options: share `withDeadlines` via `overlay-core` (recommended; against: moves a
file); call `runProviderStream` from the desktop side and pass the result into
`digest.ts` (against: `digest.ts` owns the call today and is pure; inverting it
spreads the digest flow over two packages).

### D11 — Render cost (F21)

1. **Batch in main.** `runAndBroadcast` coalesces consecutive `text-delta`s and
   flushes every 50 ms, or immediately before any other event, so order is kept
   and the terminal always follows the last delta. Text equality holds because a
   batch is the concatenation of its deltas.
2. **Route.** Deltas and tool events go to the panel window only (the one window
   that renders them, via `getPanelWindow()`); every window still receives the
   first event of a run and its terminal, which is all the widget needs.
3. **Measure, then memoise.** Extend `thread-view.performance.test.tsx` with a
   2 000-word streamed answer and record renders/parse time. Only if it shows a
   problem, split `AnswerMarkdown` into top-level blocks, memoise all but the last
   (the approach of Vercel's Streamdown and the AI SDK "memoized markdown"
   cookbook), keeping `react-markdown` without raw HTML.

Options: main-side batching (recommended; against: adds up to 50 ms latency to
each word); renderer `requestAnimationFrame` batching (against: the IPC and
structured-clone cost per delta remains, for every window); adopt Streamdown
(against: a large dependency with its own HTML/plugin surface in a privileged
renderer, for an unmeasured problem). AI SDK's `useChat` exposes the same idea
as a UI throttle (`experimental_throttle`, now `throttle`, 50 ms in its docs).

### D12 — Log correlation (F22)

`ProviderRequest.traceId?: string` (ADR-0034 D4). `coalesceModels` logs
`provider.fallback` and `provider.answered_by` with `traceId`, and logs
`provider.answered_by` on **any** terminal when `index > 0`, with
`outcome: "done" | "error"`. Adapters add it to their raw `logError` records. The
redaction vocabulary adds `traceId` as an id key.

Option rejected: logging the correlation only in `ask-session.ts` around the
stream (against: the chain's own records, where the fallback actually happens,
would still be unlinked).

## 4. Invariants (testable)

- **I1 — One terminal.** For every `askId`, `ask:chunk` carries exactly one event
  of type `done | error | refused | cancelled`, on every path: success, provider
  error, timeout, user cancel at any point, session close, save failure, and a
  window whose `webContents.send` throws.
- **I2 — Nothing after the terminal.** No `ask:chunk` event for an `askId` follows
  its terminal, in main's broadcast order and in `use-ask` state.
- **I3 — Text equality.** For a `done`, `done.text` equals the concatenation of
  every `text-delta` broadcast for that `askId`. For an interrupted row,
  `answer` equals that concatenation. Holds across tool turns and batching.
- **I4 — Prompt abort.** After `ask:cancel`, the `cancelled` terminal is
  broadcast without waiting for the provider's next chunk or a deadline, and the
  attempt's `AbortSignal` (the one passed to the SDK) is aborted. Every abandoned
  chain attempt has its signal aborted.
- **I5 — Recorded model.** The evidence `modelId`, `explanation.modelId`,
  `recap.modelId` and `ask.modelId` equal the `model` of the attempt that produced
  the text, not `request.model`, when the chain fell back.
- **I6 — Friendly errors only.** Every `error.message` on `ask:chunk` and every
  message that reaches renderer state is a member of the product's closed set of
  friendly sentences; no provider/IPC/`Error.message` text passes through.
- **I7 — One row.** For every `askId` (non-explain) the session log ends with at
  most one `ask` event, written to the session that was current when the Ask
  started.
- **I8 — No empty answer.** No `ask` event without `outcome` has `answer === ""`.
- **I9 — Persist before terminal.** When `done` is broadcast, the completed row is
  already appended; a cancel after the provider's `done` cannot remove it.
- **I10 — No `done` after abort.** No `ProviderPort` implementation yields `done`
  after its signal aborted.
- **I11 — Interrupted is labelled.** A row with partial text always has
  `outcome.kind === "interrupted"`, no `evidenceRef`, and no Explain control; main
  refuses Explain for it.

## 5. Test plan (unit tests to add)

All against fakes; no live network.

| File                                                                             | Tests                                                                                                                                                                                                                                                                                                                           |
| -------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `apps/desktop/src/main/ai/ask-deadlines.test.ts`                                 | abort while `next()` is pending returns at once and calls `iterator.return()` (I4)                                                                                                                                                                                                                                              |
| `apps/desktop/src/main/ai/provider-stream.test.ts`                               | consumer `return()` aborts the run signal; cancel while a fake provider never yields -> `cancelled` without advancing timers past 0 (I4)                                                                                                                                                                                        |
| `apps/desktop/src/main/ai/gemini-text-adapter.test.ts`                           | `abortSignal` reaches `generateContentStream`'s config; abort mid-stream yields no `RUN_ERROR`; `MAX_TOKENS` -> `finishReason: "length"`; `SAFETY` with no text -> `RUN_ERROR` code `blocked`; `promptFeedback.blockReason` with no candidates -> `blocked`                                                                     |
| `apps/desktop/src/main/ai/gemini-provider.test.ts` (chain tests live here)       | `slow` fallback aborts attempt 1's signal; early consumer exit aborts the live attempt; `done.model` is the fallback model; `empty` moves the chain, `blocked` does not; `provider.answered_by` logged on an error after fallback, with `traceId`; abort -> no `done` (I10)                                                     |
| `apps/desktop/src/main/ai/openai-provider.test.ts`, `anthropic-provider.test.ts` | classifier: a `400 invalid_request_error` mentioning "quota"/"timeout"/"500" is `other`; Anthropic `RUN_ERROR code: max_tokens` with text -> `done/length`, without text -> `empty`; closed-set friendly messages (I6)                                                                                                          |
| new `apps/desktop/src/main/ai/chat-provider.test.ts`                             | `runChat`: tool-turn separator emitted as a delta and in `done.text` (I3); empty drained run -> `error` code `empty`; abort -> no terminal                                                                                                                                                                                      |
| `apps/desktop/src/main/ai/ask-session.test.ts`                                   | evidence/explanation record `done.model` (I5); empty `done` is not persisted (I8); append happens before `done` is yielded (I9); user cancel during `writeEvidence` still persists; error after text writes an interrupted row whose `answer` equals the yielded deltas (I3, I11); `runExplain` refuses a parent with `outcome` |
| `apps/desktop/src/main/ipc/ask.ipc.test.ts`                                      | a `send` that throws on one window: run completes, one terminal, one row, no unhandled rejection (I1, I7); save failure -> single `error` terminal, no `done` (I2); session switch mid-run -> row lands in the original session (I7); delta batching keeps order and text (I3); deltas only to the panel window                 |
| `apps/desktop/src/renderer/src/features/ask/use-ask.test.ts`                     | cancel before id + re-ask: run #1's id is cancelled and its events never reach state (F15); events after a terminal ignored (I2); `.catch` message is the translated key (I6)                                                                                                                                                   |
| `apps/desktop/src/renderer/src/features/widget/use-ask-widget-status.test.ts`    | a late `cancelled` for a previous `askId` does not reset an answering run                                                                                                                                                                                                                                                       |
| `apps/desktop/src/renderer/src/features/thread/ask-bubble.test.tsx`              | interrupted row renders text + cause line, no Explain, no badges; `length` row renders the note; a completed row with `outcome` never counts as completed                                                                                                                                                                       |
| `apps/desktop/src/renderer/src/features/ask/ask-panel.test.tsx`                  | `error`/`cancelled` with text keeps the provisional row settled and does not restore the question; Stop shown while streaming text                                                                                                                                                                                              |
| `packages/overlay-core/src/provider-port.test.ts`                                | `collectProviderResponse` with an aborted signal reports cancellation, not "no terminal"                                                                                                                                                                                                                                        |
| `packages/overlay-core/src/digest.test.ts`                                       | abort and deadline end the digest attempt as a recorded failure, not a hang                                                                                                                                                                                                                                                     |
| `packages/overlay-core/src/transcript-md.test.ts`, `thread-view.test.ts`         | interrupted rows export/project with their text and label                                                                                                                                                                                                                                                                       |
| `apps/desktop/src/renderer/src/features/thread/thread-view.performance.test.tsx` | baseline renders for a long streamed answer (D11 step 3)                                                                                                                                                                                                                                                                        |

## 6. Manual live-test checklist

Run against the packaged app on real keys. Use the owner's four React interview
smoke questions for "a normal Ask".

1. Gemini, normal Ask: answer streams, ends, row persists; reload shows the same
   text; evidence `modelId` matches the log's `provider.answered_by` (or the
   requested model when there was no fallback).
2. Gemini, press **Stop** during "thinking" (before the first word): the row
   ends within ~1 s; the log shows no further `gemini.chatStream` records for that
   Ask; network inspector (or `lsof -i`) shows the connection closed.
3. Gemini, press **Stop** mid-answer: text stays, labelled stopped; reload keeps
   it; no Explain button.
4. OpenAI and Anthropic: repeat 1–3.
5. Force a fallback (set a profile `model:` to a retired id): answer arrives from
   the next model; evidence and explanation record the answering model; log has
   `provider.fallback` with `traceId` = the `askId`.
6. Close the session mid-answer: interrupted row is in **that** session's
   `events.jsonl`; starting a new session immediately does not receive it.
7. Ask, cancel before the first word, re-ask immediately: the second answer
   contains only its own text; the widget does not drop to idle mid-answer.
8. A tool-using profile question ("what did my notes say about X"): the preamble
   and the answer are separate paragraphs.
9. A long answer (ask for a long code listing): streaming stays smooth; the panel
   does not lag typing in the composer.
10. Local model: make the server fail (stop it mid-answer): the row shows a
    friendly sentence, never `local-provider: …`.
11. Explain on a completed answer, then on an interrupted one (control absent).
12. Prompt likely to be blocked (only if the owner wants to test it): friendly
    "declined" message, no second model attempt in the log.

## 7. Implementation order (independently shippable PRs)

Each PR keeps `bun run verify` green and is reviewable alone.

1. **PR 1 — Abort reaches the network (D1).** Gemini `abortSignal`; abort racers in
   `withDeadlines` and `withinBudget`; `finally` aborts in `coalesceModels` and
   `runProviderStream`; `runChat` silent after abort. Main only, no shape change.
   Smallest, highest visible value.
2. **PR 2 — Renderer run identity (D8).** `use-ask` run token and terminal guard;
   widget keyed by `askId`. Renderer only; independent of everything else.
3. **PR 3 — Main terminal discipline (D5, D6 without D7).** Safe broadcast, latch,
   one row per `askId`, persist-before-terminal, session-bound log, awaitable
   `abortAll`. Implements ADR-0033.
4. **PR 4 — Port terminal contract (D2, D3, D4, D12).** `done.model`, `traceId`,
   empty/blocked/length mapping, tool-turn separator, recorded model everywhere.
   Implements ADR-0034. Touches many tests mechanically (`done` fixtures).
5. **PR 5 — Interrupted answers (D7).** Outcome kind, row write, bubble/panel/
   export changes, Stop control, Explain guard. Implements ADR-0032. Depends on
   PR 3 (persist-before-terminal) and PR 4 (`model` on the interrupted row).
6. **PR 6 — Friendly errors (D9).** Local error mapper, IPC/hook messages,
   classifier tightening, closed-set tests. Independent; can land any time after
   PR 4 if classifier codes come from PR 4's `code` plumbing.
7. **PR 7 — Digest stream (D10).** Coordinate with the thinking spec for the
   deadline value; can ship with a provisional value equal to Explain's.
8. **PR 8 — Render cost (D11).** Batching and routing first; memoised Markdown
   only if the performance test shows the need.

## 8. Relationship to existing decisions

- **ADR-0026 (model chain)** — kept: fallback only before anything streamed, only
  inside the chosen provider. D3 adds two failure kinds to its vocabulary.
- **ADR-0027 (raw logged, friendly shown)** — applied further: its non-goal
  "changing `local-provider.ts`" is lifted by D9 because the local path now
  leaks raw text into the Explain slot; its non-goal on a correlation id is
  reversed by ADR-0034. Its reopen condition ("a raw provider record cannot be
  traced to its caller while diagnosing a real incident") is **not** formally met;
  the reason it gave for waiting — not touching the port — no longer holds once
  ADR-0034 touches it.
- **ADR-0030/0031** — ADR-0030's "the app records which model produced each
  answer" is made true again by ADR-0034.
- **ADR-0007** — unaffected; the stable prefix and request shape do not change
  (`traceId` is never sent to a provider).
- Composer cleanup plan decision 3 (outcome rows) — narrowed by ADR-0032.

Reusable guidance: the renderer/main IPC rules in the hub's
[desktop/ipc-contract.md](https://github.com/csdev19/general-knowledge/blob/main/desktop/ipc-contract.md)
and the logged-vs-shown split in
[error-handling/error-handling-overhaul.md](https://github.com/csdev19/general-knowledge/blob/main/error-handling/error-handling-overhaul.md).
The hub has no page on streaming LLM answers yet; the invariants in §4 are
product-agnostic and are a candidate for one once implemented.

## References

- AG-UI event protocol (one `RUN_FINISHED` or `RUN_ERROR` per run), as consumed by
  `@tanstack/ai` 0.64.1.
- Vercel AI SDK: [Stopping streams](https://v6.ai-sdk.dev/docs/advanced/stopping-streams),
  [chatbot `throttle` and `onFinish` `isAbort`](https://app.unpkg.com/ai@7.0.90/files/docs/04-ai-sdk-ui/02-chatbot.mdx),
  [stream abort handling](https://ai-sdk.dev/v5/docs/troubleshooting/stream-abort-handling).
- Streamdown (block-memoised streaming Markdown):
  [overview](https://www.mintlify.com/vercel/streamdown) — third-party summary,
  not verified against the repository.
- `@google/genai@2.21.0` `genai.d.ts`: `GenerateContentConfig.abortSignal`
  (line 5574), client-only abort note (lines 1575-1581), `FinishReason` and
  `BlockedReason` enums.
- `@tanstack/ai-anthropic@0.19.4` `dist/esm/adapters/text.js` (`message_delta`
  stop-reason switch) and `model-meta.js` (`getAnthropicDefaultMaxTokens`).

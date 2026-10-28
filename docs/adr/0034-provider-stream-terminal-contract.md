# ADR 0034 — The provider stream says which model answered, and how it ended

- **Status:** accepted; implemented (answer-stream reliability PRs, see [`docs/progress.md`](https://github.com/csdev19/invisible-assistant/blob/f1b179aa46f89f0cd79d9130a8aebabaea537553/docs/progress.md#answer-stream-reliability-pr-4-the-provider-streams-terminal-contract-2026-10-13)). Amended 2026-10-21 (see Amendment).
  Not verified live. The "currently" wording in Context is the pre-change state (337c062). Amended 2026-10-27 by ADR-0087 (Anthropic refusals).
- **Date:** 2026-10-13
- **Spec:** `docs/specs/2026-10-13-answer-stream-reliability.md` (items D1, D2, D3, D8).
- **Amends:** `ProviderPort` in `packages/overlay-core/src/provider-port.ts`;
  ADR-0027's non-goal "Passing a correlation id into the adapter" (see Decision 4).
  **Applies** ADR-0030's rule that the app records which model produced each
  answer, which the model chain (ADR-0026's 2026-09-30 amendment) currently breaks.

## Context

`ProviderPort.sendToProvider` yields a small product-owned union. Four gaps in what
its terminal events say:

1. **Which model answered.** Since the model chain, the model that answered can
   differ from `request.model`. `done` carries no model. `ask-session.ts:470`
   writes `result.modelId` (the requested one) into the evidence snapshot,
   `:727` writes it into the `explanation` event, `recap-session.ts:242` into the
   `recap` event. The answering model reaches only the log, as
   `provider.answered_by` (`chat-provider.ts:313`), and only on success.
2. **A stream that was aborted.** The port says an adapter "should at least stop
   yielding" once aborted. `runChat` (`chat-provider.ts:238`) yields `done` with
   the partial text after `chat()` stops on abort; today `withDeadlines` happens
   to drop it.
3. **A completion with nothing in it.** A Gemini safety block, a blocked prompt
   (`promptFeedback.blockReason`, no candidates) or an Anthropic
   `stop_reason: "refusal"` all end as `done` with `text: ""`
   (`gemini-text-adapter.ts:431-465`; `@tanstack/ai-anthropic@0.19.4`
   `adapters/text.js`, `message_delta` default branch). `ask-session.ts:440`
   persists that as a completed answer, and `ask-bubble.tsx:99` renders an empty
   answer as "Waiting for an answer…" forever.
4. **A truncated completion.** Gemini `MAX_TOKENS` is mapped to `finishReason:
"stop"` (`gemini-text-adapter.ts:462`). Anthropic `max_tokens` arrives as
   `RUN_ERROR` with `code: "max_tokens"`, classified `other`, shown as "Anthropic
   is unavailable", text discarded.

## Decision

1. **`done` carries `model`**: the id of the model whose attempt produced it.
   `error` carries `model` when an attempt was running. Every consumer records
   `done.model`, never `request.model`, as the model of the answer.
2. **An aborted stream ends without a terminal.** After the signal aborts, an
   adapter yields nothing further, `done` included. The caller
   (`runProviderStream`) synthesises `cancelled`. `local-provider.ts` already
   behaves this way and is the reference.
3. **A completion with no text and no tool call is not a `done`.** It is an
   `error` with a failure kind:
   - `empty` — the model returned nothing with no stated reason. Retryable on the
     next model of the same provider, like `overloaded`.
   - `blocked` — the provider stated a block or refusal (Gemini `SAFETY`,
     `PROHIBITED_CONTENT`, `RECITATION`, a prompt `blockReason`). Not retryable:
     the same prompt is expected to be blocked again.
     A truncated completion **with** text is `done` with `finishReason: "length"`,
     for every provider.
4. **`ProviderRequest` gains an optional opaque `traceId`.** Main passes the
   `askId`/`recapId`/`explanationId`; the model chain and adapters put it on their
   log records (`provider.fallback`, `provider.answered_by`, raw errors). It is
   never sent to a provider. This reverses ADR-0027's non-goal, whose only stated
   reason was not touching the port; this ADR touches the port anyway.

## Alternatives rejected

- **A non-terminal `attempt`/`model` event each time the chain switches.** It
  would also give the log its correlation, but every consumer would have to track
  "the latest model" and `withDeadlines` would count it as a first chunk, disarming
  the first-chunk deadline before any answer arrived.
- **A side-channel callback (`onModelChange`) in `sendToProvider`'s options.** Not
  serialisable, invisible to `collectProviderResponse`, and easy to forget at a
  call site.
- **Treat every empty completion as retryable (the audit's first proposal).**
  Simple, but a safety block would cost a second, third billed request that is
  expected to be blocked the same way, and add seconds to a live answer.
- **Keep empty `done` and handle it in `ask-session.ts`.** Each caller (Ask,
  Explain, Recap, digest) would need the same rule, and the chain could never
  move on, because the decision is made after the chain returns.

## Consequences

- Adapters change: `gemini-text-adapter.ts` maps finish reasons and prompt
  feedback; `runChat` maps Anthropic's `max_tokens` `RUN_ERROR` to `done/length`
  when text exists, and turns an empty run into an `error`.
- **Known limit:** `@tanstack/ai-anthropic` maps `refusal` to a plain
  `RUN_FINISHED stop`, so an Anthropic refusal with no text is classified `empty`
  (retried once on the next Claude model) rather than `blocked`. Fixing that needs
  the adapter to expose `stop_reason`.
- Tests that construct `done` events need a `model` field.
- The `traceId` is product data in a log record; it is an id, not content, so
  ADR-0013's redaction vocabulary needs only the key added.

## Non-goals

- Cross-provider fallback (the chosen provider is always used).
- Token usage and thinking budgets (the thinking-models spec).
- Recording every attempted model per answer; the log keeps the chain.

## Reopen when

- A provider can switch models server-side within one request (a router), so "the
  model that answered" is no longer one id.
- Blocked prompts turn out to succeed on another model often enough to make
  retrying them worth the cost.
- `@tanstack/ai` exposes the provider's raw stop reason, which would let
  Anthropic refusals be classified `blocked`.

## Amendment (2026-10-21)

- A completed `ask` event also records `requestedModelId`, the model the run asked
  for, but only when it differs from `modelId` (a fallback answered). Two ids, not
  the chain: the non-goal "recording every attempted model per answer" stands.
- The panel shows the answering model under every saved answer, and both ids when
  a fallback answered; the rail and Home show the model a run will request first.
  See `desktop/flow/panel.mdx` and `desktop/flow/live-session.mdx`.

## Amendment (2026-10-27): the Anthropic refusal limit is closed

The "Known limit" above no longer applies. `@tanstack/ai-anthropic` 1.0.0 maps
`stop_reason: "refusal"` to `RUN_FINISHED` with `finishReason: "content_filter"`, so a refusal
with no text is `blocked`, not `empty`, and is not retried on the next Claude model
(`anthropic-provider.test.ts`, "Anthropic refusals"). ADR-0087 records the upgrade.

# ADR 0084 — Every answer runs through TanStack AI 1.0, on official adapters where they exist

- **Status:** accepted (2026-10-27, owner decision: "si nada se rompe… me encantaría trabajar con
  tanstack-ai"). Implemented on branch `feat/desktop-tanstack-ai-v1`: the 1.0 upgrade, and
  local Qwen through `chat()` with the `<think>` guard as middleware. The official Gemini adapter
  is **not** adopted: it fails decision 3's condition (see Consequences). Local answers were
  checked against a real llama-server (Qwen3.5-4B) outside the app, not in the running app.
- **Date:** 2026-10-27
- **Relates to:** [ADR 0003](0003-overlay-stack-and-electron-pin.md) (exact pins),
  [ADR 0030](0030-openai-as-a-direct-reasoning-provider.md),
  [ADR 0031](0031-anthropic-as-a-third-reasoning-provider.md),
  [ADR 0034](0034-provider-stream-terminal-contract.md),
  [ADR 0041](0041-usage-is-billed-totals-summed-per-run.md),
  [ADR 0068](0068-answers-run-locally-until-the-hosted-cloud-model-ships.md) (the default answer is
  local), Linear NIW2-531.

## Context

Cloud answers (OpenAI and Anthropic through their official TanStack adapters, Gemini through a
hand-written `TextAdapter`) share one `runChat` over `@tanstack/ai`'s `chat()`. The default answer
does not: since ADR 0068 it runs on local Qwen through `reasoning/local-provider.ts`, a hand-written
SSE client for llama-server's `/v1/chat/completions` that has no tools and reports no token usage.

TanStack AI 1.0.0 shipped on 2026-10-22; the app pinned 0.64.1. 1.0 adds an official
`@tanstack/ai-gemini`, a middleware system, and fixes two gaps this app worked around:

- Anthropic usage: 1.0 fills the counts a short `message_delta` leaves out from `message_start` and
  includes cache reads and writes in `promptTokens`. That is exactly what `anthropic-usage.ts` did;
  keeping it would count cache tokens twice.
- Anthropic refusals: 1.0 maps `stop_reason: "refusal"` to `finishReason: "content_filter"`, which
  `runChat` already treats as `blocked` (ADR 0034's known limit).

A spike on 2026-10-27 ran Qwen3.5-4B on llama-server through `@tanstack/ai-openai`'s
`createOpenaiChatCompletions` and the existing `runChat`: the same text, latency within noise over
three runs, a quiet abort, token usage reported, and Qwen called `searchProfileNotes` and answered
from the note. A server that was down came back as a raw "Connection error." after SDK retries.

## Decision

1. **Every answer runs through `@tanstack/ai` 1.0**, cloud and local, through the one `runChat`.
   Packages stay pinned exactly (ADR 0003).
2. **Effort travels as `chat({ reasoning: { level, summary: false } })`**, not as provider keys in
   `modelOptions`. 1.0 drops an unknown `modelOptions` key without failing: Claude's raw
   `output_config` was silently discarded until this was changed. `summary: false` keeps thinking
   text off the wire, since the app streams answers only. Claude now receives
   `thinking: { type: "adaptive", display: "omitted" }` explicitly, which is the adaptive default it
   ran on before.
3. **Official adapters where they exist and keep the product's guarantees.** The local model
   uses `createOpenaiChatCompletions` against llama-server. Gemini moves to `@tanstack/ai-gemini`
   only once that adapter exposes what the model chain needs: a safety block as a block, the
   failure kind and the retry delay. Our own code keeps only what TanStack AI does
   not do: the model chain (`coalesceModels`), the first-chunk budget, friendly error sentences
   (ADR 0027), and the image barrier for text-only local models, which refuses before any call.
4. **Product-specific stream rules become middleware**, not adapter code, where 1.0's hooks fit:
   the `<think>` guard is `think-guard.ts`. Error sentences stay in each provider's `onRunError`,
   the pattern every provider already shares. The tool loop keeps 1.0's default cap (five
   iterations): Qwen took three turns (two searches, then the answer) in the spike, so a
   one-round cap would have cut real answers.
5. **Tools for the local model are a separate decision**, measured on every local tier first.

## Alternatives rejected

- **Stay on 0.64.1.** Keeps two hand-written workarounds that 1.0 makes wrong (the usage wrapper
  would double-count) or unnecessary, and the Anthropic adapter cannot move past 0.19.x.
- **Keep the local port hand-written.** It works, but it is the one path most people use and the
  only one without tools, usage or the shared abort and terminal handling.
- **`createOpenaiChat` (Responses API) for llama-server.** llama-server b10865 exposes
  `/v1/responses`, but it is newer there than `/v1/chat/completions`, which the app already relies on.
- **Our own `TextAdapter` for llama-server, like Gemini's.** More code than the official
  chat-completions adapter, which the spike showed is enough.

## Consequences

- `anthropic-usage.ts` is deleted; the ADR 0041 usage tests now run against the 1.0 adapter alone.
- An Anthropic refusal with no text is `blocked` (no retry on Haiku), no longer `empty`.
- The default answer path depends on a library at 1.0.0, five days old at the upgrade. Exact pins
  and the provider tests are the guard; the first live sessions are the proof.
- Every `chat()` needs a `threadId`; an Ask passes its `traceId`, so TanStack's logs and ours share
  an id.
- **Gemini stays on our own `TextAdapter`** (`gemini-text-adapter.ts`, now on 1.0 types).
  `@tanstack/ai-gemini` 1.0.0 maps every finish reason other than `MAX_TOKENS` to `stop`, so a
  `SAFETY`, `PROHIBITED_CONTENT` or `RECITATION` finish, and a `promptFeedback.blockReason`, would
  read as an empty answer and be retried on the next model instead of shown as blocked
  (ADR-0034). Its errors carry the raw message without a status code. It does cover what ours
  does on thinking levels (Gemini 3 `thinkingLevel`, Gemini 2.5 `thinkingBudget`) and reasoning
  tokens. Mapping blocks to `content_filter` upstream is a contribution worth offering.

## Non-goals

- `@tanstack/ai-memory` (no local file backend; profiles and `history.md` already hold memory),
  `summarize()` (recaps chunk with their own prompts), compaction, persistence and resumable
  streams.
- Model fallback and the first-chunk timeout stay ours: TanStack AI 1.0 has neither.

## Reopen when

- A TanStack AI release breaks a provider in a way a pin cannot hold, or the project stops
  maintaining an adapter this app uses.
- TanStack AI ships model fallback or a first-chunk timeout, which would replace ours.
- `@tanstack/ai-gemini` reports safety blocks as `content_filter` and errors with a status code:
  then Gemini moves to it (decision 3).

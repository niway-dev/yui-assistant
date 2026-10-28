# ADR 0031 — Anthropic is a third cloud reasoning provider, called directly

- **Status:** accepted; implemented (2026-10-13, branch `feat/anthropic-provider`, now
  on `main`). Default `claude-sonnet-5-5`, fallback `claude-haiku-5-5`
  (`packages/overlay-core/src/reasoning-selection.ts`); the adapter marks the
  stable prefix with `cache_control: { type: "ephemeral" }`
  (`apps/desktop/src/main/ai/anthropic-provider.ts`). Unit-tested against fakes
  only, **not yet exercised against the live Anthropic API**, and prompt caching
  has not been verified live. **Suspended since 2026-10-21 by
  [ADR-0068](0068-answers-run-locally-until-the-hosted-cloud-model-ships.md):** the `anthropic`
  mode cannot be chosen until the hosted cloud model ships; the adapter stays. **Suspension lifted by
  [ADR-0069](0069-answering-tiers-vendors-and-models-as-one-typed-tree.md) (implemented on
  `feat/answering-registry`, 2026-10-21; not verified in the running app):** Anthropic is a selectable
  vendor under the BYOK tier on that branch. Amended 2026-10-27 by ADR-0087 (adapter 1.0: effort, usage, refusals).
- **Date:** 2026-10-13
- **Amends:** ADR-0030's non-goal "Any other provider", and D14's reasoning axis
  (`gemini | openai | local-llama` becomes `gemini | openai | anthropic |
local-llama`).

## Context

ADR-0030 added OpenAI beside Gemini and rejected Claude because the owner found
its explanations less readable for a spoken assistant. That was a preference,
not a technical objection, and ADR-0030 lists a change in that preference among
its reopen conditions.

What changed is cost, not style: the owner received $200 of Anthropic API
credits. They are already paid for, and they buy nothing unless the app can
send a request to Anthropic. OpenAI stays as it is; Claude is added beside it so
the owner can choose per session and compare.

## Decision

1. **`anthropic` is a reasoning mode**, beside `gemini`, `openai` and
   `local-llama`, with its own key stored encrypted in `credentials.json` like
   the others, a Test button in Settings, and an Anthropic option on Home's
   Cloud side. The default mode stays `local-llama` (ADR-0018).
2. **Default model `claude-sonnet-5-5`, fallback `claude-haiku-5-5`**, through
   the same model chain and per-model first-chunk budget as Gemini and OpenAI
   (`chat-provider.ts`). Prices on the Claude API as of 2026-10-13: Sonnet 5.5
   $2 / $10, Haiku 5.5 $0.10 / $0.50 (prompts up to 100K tokens) per million
   input / output tokens.
3. **Called directly, through `@tanstack/ai-anthropic` 0.19.4**, TanStack AI's
   official adapter. 0.19.4 is the newest release whose peer range
   (`@tanstack/ai ^0.64.0`) accepts the `0.64.1` this app pins; 0.19.5 and later
   need `@tanstack/ai` 0.65+. It brings `@anthropic-ai/sdk` 0.97.1 with it.
4. **Reasoning effort maps to Claude's `output_config.effort`**: `low` for live
   answers, `medium` for Explain, the same two values the app already sends.
   With no effort (recaps, digests), Anthropic's own default applies: `high` on
   Sonnet 5.5, `medium` on Haiku 5.5. The `thinking` parameter is left unset,
   which runs adaptive thinking: Sonnet 5.5 rejects `{ type: "disabled" }` and
   every manual `budget_tokens` with a 400, and at `low` effort the model may
   skip thinking on a simple question. Thinking text is not requested
   (`display` stays at its `omitted` default), because the app never shows it.
5. **The stable prefix is a prompt-cache breakpoint.** The adapter accepts
   per-prompt metadata on `systemPrompts`, so the system prompt (ADR-0007's
   stable prefix) is sent as a `system` text block with
   `cache_control: { type: "ephemeral" }`. `runChat` gained an optional
   `systemPromptMetadata` argument for this; Gemini and OpenAI do not pass it.
   The adapter reports cache reads as `cachedTokens`, which the app already
   records. The minimum cacheable prefix on Sonnet 5.5 and Haiku 5.5 is 512
   tokens; a shorter prefix silently does not cache.
6. A profile's `model:` override is used for Anthropic only when it is a
   `claude-*` id.
7. Anthropic's raw error is logged and a friendly sentence shown (ADR-0027). The
   adapter's error code is the HTTP status and its message carries the error
   body: `429` / `rate_limit_error` tries the next model as rate-limited, `404` /
   `not_found_error` as retired, `500`–`504`, `529` / `overloaded_error` /
   `api_error` as overloaded. A `401` / `authentication_error` says the key was
   rejected and is not retried; a "credit balance is too low" `400` says so,
   since prepaid credits are how this provider is paid for.
8. Log redaction already strips `sk-ant-…` keys whole: the `sk-` pattern added in
   ADR-0030 includes `-` and `_`. A test now proves it.
9. The Settings Test makes one call on `claude-sonnet-5-5` with
   `max_tokens: 32` and effort `low`. A reply cut off at that ceiling counts as
   a working key, since Anthropic accepted the key and the model answered.

## Alternatives rejected

- **Replace OpenAI with Claude.** The credits are a reason to use Claude, not a
  reason to stop offering what the owner chose a week earlier. Both stay; the
  owner picks per session.
- **A hand-written Anthropic adapter, as for Gemini.** The official adapter
  exists at a compatible version, and it already exposes the two things this
  provider needs: `output_config.effort` and `cache_control` on a system prompt.
- **Upgrading `@tanstack/ai` to reach a newer adapter.** It would move the
  Gemini and OpenAI paths too, for no feature this change needs.
- **Default to Haiku 5.5 to stretch the credits.** Sonnet 5.5 is the quality
  comparison with GPT-6 Sol the owner can actually judge; Haiku is the fallback,
  and a profile can pin it with `model: claude-haiku-5-5`.
- **Top-level automatic caching (`cache_control` on the request).** It places
  the breakpoint on the last block, which is the question, so a second Ask with
  a different question would not reuse the cached instructions.

## Consequences

- Three independent cloud providers, still **no cross-provider fallback**: when
  the Anthropic chain fails, the Ask fails; it does not fall back to OpenAI or
  Gemini.
- Changing effort between a live answer (`low`) and Explain (`medium`)
  invalidates Anthropic's messages cache but not the system-prompt cache, so the
  stable prefix still caches across both.
- A recap or digest resolves its mode the same way an Ask does, so `anthropic`
  works for them too, at Anthropic's default effort.

## Known gaps

- **Not exercised live.** No request has reached Anthropic. The model ids,
  effort values and error shapes come from Anthropic's documentation and the
  adapter's source, and the tests run the real adapter against a fake Messages
  client. The first real Test and Ask will be the first proof.
- **Prompt caching is wired but not measured.** ADR-0007 asks for two calls with
  the same stable prefix and a read of the cache counter before any cost claim.
  That has not been done for Anthropic.
- **Refusals are not handled.** Sonnet 5.5's safety classifiers can stop a
  response with `stop_reason: "refusal"`. Adapter 0.19.4 maps that to an
  ordinary finish, so a refused Ask shows a short or empty answer instead of an
  error. Anthropic's server-side `fallbacks` parameter would rescue it, but the
  adapter drops unknown request keys, so it cannot be sent without bypassing
  the adapter. Not done.
- **The 6 s live first-chunk budget may be tight** if Sonnet 5.5 thinks before
  answering at `low` effort. A slow first word moves the Ask to Haiku 5.5, which
  the log records as `provider.fallback` with reason `slow`. To be watched in
  the first live sessions.
- `claude-haiku-5-5` is missing from the adapter's model catalog, so the adapter
  uses its generic 64,000-token output ceiling for it. Harmless for streamed
  answers, but the cast that passes the id through hides any future rename.

## Non-goals

- Cross-provider fallback.
- Changing which mode is the default (`local-llama`, ADR-0018).
- Showing Claude's thinking text.
- Bedrock, Vertex AI or any other way of reaching Claude than the Claude API.

## Reopen when

- The credits run out and the owner does not want to pay for Claude directly.
- Anthropic proves as unavailable as Gemini was, which would make
  cross-provider fallback urgent.
- TanStack AI's Anthropic adapter gains refusal handling or the `fallbacks`
  parameter, or the app moves to `@tanstack/ai` 0.65+, which allows a newer
  adapter.
- A live measurement shows the stable prefix does not cache, or the 6 s budget
  sends most live answers to Haiku.

## Amendment (2026-10-21): suspended until the hosted cloud model ships

[ADR-0068](0068-answers-run-locally-until-the-hosted-cloud-model-ships.md) closes every cloud
reasoning mode, `anthropic` included, until the hosted cloud model ships. Settings lists "Anthropic
(cloud) — Coming soon" disabled, the Anthropic key row has no key field and no Test, a stored
`anthropic` mode is read back as `local-llama`, and main refuses the mode at `settings:update`,
`session:start` and provider resolution. The adapter, its default and fallback models and its tests
are unchanged and unreached. The decision above returns when ADR-0068 is reopened.

## Amendment (2026-10-27): `@tanstack/ai-anthropic` 1.0.0

Decision 3's version reasoning is obsolete: the app pins `@tanstack/ai` and
`@tanstack/ai-anthropic` at `1.0.0` (ADR-0087). Three facts above changed:

- **Effort.** 1.0 drops an `output_config` passed in `modelOptions`. Effort now goes through
  `chat({ reasoning: { level, summary: false } })`, which the adapter sends as
  `output_config.effort` plus an explicit `thinking: { type: "adaptive", display: "omitted" }`.
  Thinking is still adaptive; it is no longer absent from the request.
- **Usage.** The adapter fills missing counts from `message_start` and includes cache reads and
  writes in `promptTokens`, so `anthropic-usage.ts` is deleted (ADR-0041).
- **Refusals.** "Refusals are not handled" no longer holds: 1.0 maps `stop_reason: "refusal"` to
  `finishReason: "content_filter"`, which `runChat` turns into `blocked`. The `fallbacks` request
  key is still not sent.

None of this is verified against the live Anthropic API.

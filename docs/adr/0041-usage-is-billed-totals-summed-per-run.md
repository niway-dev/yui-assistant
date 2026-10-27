# ADR 0041 — Recorded token usage means billed totals, summed over the whole run

- **Status:** accepted; implemented. Recorded by the spec
  `docs/specs/2026-10-13-thinking-models-and-timing.md` (D6, D7). `ProviderUsage` now has
  `cacheWriteTokens`, `reasoningTokens` and `turns` (`packages/overlay-core/src/provider-port.ts`),
  and Anthropic usage is summed in `apps/desktop/src/main/ai/anthropic-usage.ts`. The
  per-provider caching check that amends ADR-0007 is still **unverified** live. Amended 2026-10-27 by ADR-0084: `anthropic-usage.ts` is deleted, the adapter reports billed usage itself.
- **Date:** 2026-10-13
- **Amends:** ADR-0007's verification procedure (now per provider, with current minimums and cache
  writes); ADR-0031 decision 5 ("the adapter reports cache reads as `cachedTokens`, which the app
  already records") and its consequence on effort and caching.

## Context

`ProviderUsage` (`inputTokens`, `outputTokens`, `totalTokens`, `cachedTokens`) is what the log records
and what ADR-0007's cache check reads. Its fields mean different things per provider:

- **Anthropic.** `input_tokens` counts only the tokens after the last cache breakpoint. Total input
  is `cache_read_input_tokens + cache_creation_input_tokens + input_tokens`
  ([prompt caching](https://platform.claude.com/docs/en/build-with-claude/prompt-caching)). Adapter
  0.19.4 reads usage only from `message_delta`. Anthropic's streaming docs show that event both with
  only `output_tokens` and with every input field
  ([streaming](https://platform.claude.com/docs/en/build-with-claude/streaming)). Cache writes are
  dropped by the app. With the short shape, an Anthropic Ask would log input 0 and no cache reads,
  so ADR-0007's check would read "no hits" whatever happened.
- **Gemini.** `candidatesTokenCount` excludes thinking, which is reported separately as
  `thoughtsTokenCount` and billed as output
  ([UsageMetadata](https://ai.google.dev/api/generate-content#UsageMetadata),
  [thinking](https://ai.google.dev/gemini-api/docs/generate-content/thinking)). The app drops it.
- **OpenAI.** `input_tokens` includes cached and cache-write tokens, and `output_tokens` includes
  reasoning ([prompt caching](https://developers.openai.com/api/docs/guides/prompt-caching),
  [reasoning](https://developers.openai.com/api/docs/guides/reasoning)). OpenAI now bills cache
  writes at 1.25× on GPT-5.6 and later. The adapter drops `cache_write_tokens`.
- **Every tool-calling Ask** keeps only its last turn's usage, losing the first turn, which carries
  the whole stable prefix.

ADR-0031 also claimed that changing effort "invalidates Anthropic's messages cache but not the
system-prompt cache". Anthropic's invalidation table says the effect on the tools and system caches
is "model-specific", and that a tool-definition change invalidates everything. An Explain sends no
tool where the Ask did, so it cannot reuse the Ask's cache in any case.

ADR-0007 assumed a ~1,024-token Gemini minimum. Gemini 3.8 Flash and 3.6 Flash need 4,096
([caching](https://ai.google.dev/gemini-api/docs/caching)). ADR-0007's reopen condition "adding a
second cloud provider" has fired twice (ADR-0030, ADR-0031) without the verification being repeated.

## Decision

1. **`ProviderUsage` means billed totals.** `inputTokens` is every billed input token: uncached,
   cache read and cache write. `outputTokens` is every billed output token, visible and reasoning.
   New optional fields: `cacheWriteTokens` and `reasoningTokens` (subsets of the two totals), and
   `turns`. Each provider normalizes into this meaning in one function of its own.
2. **A run's usage is the sum of its turns.** It is absent only when no turn reported any usage.
   A field the provider never reports stays absent, logged as `null`, never `0`.
3. **Anthropic usage is completed at the SDK client.** A thin wrapper around the client given to
   `createAnthropicChatWithClient` merges `message_start` usage into the final `message_delta`.
   This leaves the adapter unforked and needs no `@tanstack/ai` upgrade.
4. **ADR-0007's verification runs for all three cloud providers** with each provider's current
   documented minimum (Gemini 4,096 on 3.8 Flash; OpenAI 1,024; Anthropic 512). It reads cache reads
   and cache writes, and its result is recorded in ADR-0007's status.

## Alternatives rejected

- **Keep provider-native meanings and document them.** Every reader of the log would have to know
  which provider wrote a line, and a summed or compared figure would be wrong by construction.
- **Fork or patch the Anthropic adapter.** It works, but every adapter bump means re-applying a
  patch. The client wrapper sits at a seam the tests already use.
- **Upgrade `@tanstack/ai-anthropic`.** Versions 0.19.5 and later need `@tanstack/ai` 0.65+, which
  ADR-0031 declined for the Gemini and OpenAI paths.
- **Derive missing totals** (for example Gemini output as total minus prompt). That would make a
  fabricated number look authoritative, which `provider-port.ts` already forbids.

## Consequences

- Logged Anthropic input and Gemini output rise to what the bill shows. Older log lines are not
  comparable with newer ones. The change date marks the boundary.
- A cache hit is visible on every provider, so ADR-0007's question can be answered from ordinary
  session logs, not only from a dedicated test.
- OpenAI cache writes stay unknown (`null`) until the adapter reports them.

## Non-goals

- Cost in money. The log records tokens; prices change.
- Local llama usage.

## Reopen when

- An adapter upgrade reports these fields natively. Then remove the wrapper or the normalization.
- A provider changes what its usage fields include, visible as logged totals that disagree with that
  provider's billing page for the same day.

## Amendment (2026-10-27): the Anthropic wrapper is gone

The reopen condition "an adapter upgrade reports these fields natively" is met.
`@tanstack/ai-anthropic` 1.0.0 fills the counts a short `message_delta` leaves out from
`message_start`, and its `promptTokens` already includes cache reads and writes. Keeping
`anthropic-usage.ts` would have counted cache tokens twice, so it is deleted (ADR-0084). The
decision is unchanged: `inputTokens` is the billed input. The usage tests now run against the
adapter alone. The per-provider caching check stays unverified live.

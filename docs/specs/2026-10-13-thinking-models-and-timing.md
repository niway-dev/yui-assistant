# Thinking models and timing: effort, model chains, time budgets, usage and caching

- **Status:** partly built. PRs 1, 2, 3, 5 and 6 are built (archived progress entries "Thinking models,
  [PR 1](https://github.com/csdev19/invisible-assistant/blob/f1b179aa46f89f0cd79d9130a8aebabaea537553/docs/progress.md#thinking-models-pr-1-gemini-chain-override-rule-effort-high-2026-10-13)" to "[PR 6](https://github.com/csdev19/invisible-assistant/blob/f1b179aa46f89f0cd79d9130a8aebabaea537553/docs/progress.md#thinking-models-pr-6-spending-caps-and-exhausted-quota-are-not-retried-2026-10-13)": Gemini chain and effort, thought signatures, billed-total usage, key tests,
  spending caps not retried). **Not built:** PR 4 (the `REQUEST_TIMING` table and per-kind
  effort and time budgets, ADR-0040, still proposed; `REQUEST_TIMING` is absent from the code) and
  PR 7 (live tuning). Original status: proposed (design only, no code). Written against
  `origin/main` at `337c062`.
- **Date:** 2026-10-13
- **Sibling specs:** `2026-10-13-answer-stream-reliability.md` owns the stream itself — abort
  propagation, the terminal-event guarantee, empty answers and the recorded/served model. This spec
  only references those items where a timing or usage decision depends on them.
- **ADRs:** creates [ADR-0038](../adr/0038-the-chosen-provider-is-the-only-provider.md),
  [ADR-0039](../adr/0039-gemini-default-returns-to-gemini-3-8-flash.md),
  [ADR-0040](../adr/0040-effort-and-time-budgets-per-request-kind.md),
  [ADR-0041](../adr/0041-usage-is-billed-totals-summed-per-run.md) (all proposed).

## In one minute

**Summary.** The app drives thinking models from four providers through one port. Reading the
code and the providers' current documentation found four groups of problems: the Gemini chain
calls the same backend twice; the time budgets cut thinking models off before they speak, or never
let the fallback run at all; the token counts understate what is billed (Anthropic input, Gemini
thinking, tool-calling Asks, cache writes); and a Gemini tool round trip drops the thought
signature that Gemini 3 requires. This spec fixes them in seven independently shippable PRs, then
uses a live measurement on the owner's four React interview questions to set the final numbers.

| #   | Decision                                                                                                                                                                                                                                                                                                               | Why                                                                                                                                                                                                   | ADR                                                                                                  |
| --- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| D1  | The provider the owner chooses is the only one called. Fallback happens only between models of that provider.                                                                                                                                                                                                          | Owner decision. Also, each provider's answer style differs, and Explain replays the answer's model.                                                                                                   | **ADR-0038** (new); amends ADR-0030 and ADR-0031 "Consequences"                                      |
| D2  | Gemini chain becomes `gemini-3.8-flash` → `gemini-3.5-flash-lite`.                                                                                                                                                                                                                                                     | `gemini-3.5-flash` now routes to `gemini-3.6-flash`, and 3.6 is also in the chain, so one backend is tried twice. 3.8 Flash and 3.5 Flash-Lite are the two models Google recommends for new projects. | **ADR-0039** (new); amends ADR-0026                                                                  |
| D3  | Effort per request kind: live Ask `low`, Explain `high`, recap `medium`, digest `medium`, key test `low`. `ProviderRequest.reasoningEffort` gains `high`.                                                                                                                                                              | Explain is for depth. A request that names no effort gets each provider's own default, which differs (`high` on Sonnet 5.5, `medium` elsewhere).                                                      | **ADR-0040** (new); amends ADR-0026 (2026-10-01 amendment), ADR-0030 decision 4, ADR-0031 decision 4 |
| D4  | One timing table per request kind, with the invariant `(chainLength − 1) × perModelBudget + lastModelFloor ≤ outerFirstChunk < overall`, enforced by a unit test. Explain: 45 s per model, 100 s outer, 180 s overall. Recap: 20 / 45 / 120 s. Digest gets a signal and deadlines for the first time: 30 / 90 / 300 s. | Today Explain's thinking model is abandoned at 20 s inside a 60 s deadline. The recap fallback never runs because inner and outer are both 20 s. The digest can hang forever.                         | **ADR-0040**                                                                                         |
| D5  | Silence means "no visible output". A thinking phase does not extend a model's budget. Each attempt logs when the provider accepted it, so the measurement can decide later whether a two-phase budget is worth adding.                                                                                                 | The person waiting sees nothing while a model thinks. Only measurement can show whether "accepted but thinking" and "queued or saturated" need different timers.                                      | **ADR-0040**                                                                                         |
| D6  | `ProviderUsage` means billed totals: input includes cached and cache-written tokens, and output includes reasoning tokens. It gains `cacheWriteTokens`, `reasoningTokens` and `turns`, and a tool-calling run sums every turn.                                                                                         | ADR-0007's cache verification and any cost figure both read these fields. Today they understate Anthropic input, Gemini output and every tool-calling Ask.                                            | **ADR-0041** (new); amends ADR-0007 procedure and ADR-0031 decision 5                                |
| D7  | Anthropic usage is completed by a thin wrapper around the SDK client: it merges `message_start` usage into the final `message_delta`.                                                                                                                                                                                  | Adapter 0.19.4 reads usage only from `message_delta`. Anthropic's docs show `message_delta` carrying only `output_tokens` in some cases. The adapter cannot be upgraded under `@tanstack/ai` 0.64.1.  | ADR-0041                                                                                             |
| D8  | The Gemini adapter replays `thoughtSignature` on the function-call part it sends back, and never lets a `thought: true` part reach the answer.                                                                                                                                                                         | Gemini 3 rejects a function call without its signature with a 400. No thought text leaks today, but nothing stops it.                                                                                 | none (bug fix)                                                                                       |
| D9  | A profile's Gemini override must be a `gemini-*` id, and the thinking knob is sent only to Gemini 3 and later.                                                                                                                                                                                                         | Today any string is accepted. A `gpt-*` id costs a 404 hop, and a `gemini-2.*` id gets `thinkingLevel`, which Gemini 2.5 does not accept.                                                             | none (same prefix rule ADR-0030/0031 already use)                                                    |
| D10 | An exhausted spending cap or quota is not retried on the next model, and the message says what to do.                                                                                                                                                                                                                  | The cap belongs to the key or project, so every model in the chain fails the same way. "Try again shortly" is false.                                                                                  | none (applies ADR-0027)                                                                              |
| D11 | A Settings key test passes only if visible text comes back, and it tests every model in the provider's chain (fallback failures show as warnings).                                                                                                                                                                     | Today a cut-off answer counts as success, and fallback ids are never checked.                                                                                                                         | none                                                                                                 |
| D12 | Local llama stays as it is. Add a guard that drops a leading `<think>…</think>` block.                                                                                                                                                                                                                                 | `--reasoning off` is sound for Qwen3.5, but a future catalog model could put reasoning inline.                                                                                                        | none                                                                                                 |

**Open questions for the owner** (each with a recommendation in its section):

1. Recap and digest at `medium` effort: confirm, or prefer `low` for recap during a live call? (§5.3)
2. Move the OpenAI default to `gpt-6.1-sol`? Same price, cheaper cache reads, newer. (§5.9)
3. Keep `gemini-3.6-flash` as a third Gemini model for capacity diversity? That changes the timing
   invariant from 2 to 3 models. (§5.1)
4. When Explain falls back to Flash-Lite, send it `high` (depth) or `medium` (speed)? (§5.2)
5. If Sonnet 5.5 at `low` misses the 6 s live budget in the measurement: raise Anthropic's live
   budget, or accept that Haiku 5.5 answers most live Asks? (§7)
6. In the key test, should a fallback model's failure be a warning (recommended) or a failure? (§5.8)

**Out of scope.** The confidential-profile feature. Everything the stream-reliability sibling spec
owns: abort propagation to the HTTP request, terminal events, empty answers, and recording which
model actually served an answer. Refusal handling (`stop_reason: "refusal"`, ADR-0031 known gap).
Cross-provider fallback (D1 rules it out). The Interactions API. Anthropic's per-message effort
beta. Local llama prompt caching and usage reporting.

---

### Owner answers (2026-10-13)

These settle the open questions above; where they differ from a proposal in the
detail sections, the answer wins.

- **Anthropic live model:** Claude Sonnet 5.5 stays the default. Its live budget
  must be "just enough": set it from the live measurement, per provider if Sonnet
  needs more than 6 s, rather than accepting that Haiku answers most live Asks.
- **OpenAI default:** move to `gpt-6.1-sol`.
- **Recap and digest effort:** `medium` (the owner tested it and finds it useful).
- Remaining questions take the recommendation written in this spec.

## 1. Evidence markers

Every claim below carries one marker:

- **[code]**: confirmed by reading the code at `337c062`, file and line given. Nothing was executed.
- **[adapter]**: confirmed by reading the installed adapter's shipped source
  (`@tanstack/ai-anthropic` 0.19.4, `@tanstack/ai-openai` 0.26.0, `@tanstack/openai-base` 0.12.3,
  `@tanstack/ai` 0.64.1, `@google/genai` 2.21.0, `@anthropic-ai/sdk` 0.97.1).
- **[docs]**: confirmed by the provider's current documentation, fetched 2026-10-13, URL given.
- **[unverified]**: neither code nor docs settle it. It goes into the live measurement plan (§7).

## 2. Per-provider matrix

### 2.1 Effort: source, parameter sent, documentation, verdict

| Provider / model                             | Effort source today                                                           | Parameter sent                                                                                                          | What the docs say                                                                                                                                                                                                                                                                                                                               | Verdict                                                                                                                                  |
| -------------------------------------------- | ----------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| Gemini `gemini-3.5-flash` (current default)  | Ask `low`, Explain `medium` (`ask-session.ts:354`, `:624`); recap/digest none | `thinkingConfig.thinkingLevel` (`gemini-text-adapter.ts:252-258`)                                                       | The id is not shut down and "automatically routes API requests to `gemini-3.6-flash`" [docs: [deprecations](https://ai.google.dev/gemini-api/docs/deprecations)]. 3.6 Flash accepts `minimal`/`low`/`medium`/`high`, default `medium` [docs: [thinking, Thinking Level table](https://ai.google.dev/gemini-api/docs/generate-content/thinking)] | Works, but it is an alias (D2)                                                                                                           |
| Gemini `gemini-3.8-flash` (proposed default) | —                                                                             | same                                                                                                                    | `low`, `medium` (default), `high`; `minimal` is "Not supported (error)" [docs: thinking]                                                                                                                                                                                                                                                        | `high` valid. Never map anything to `minimal`                                                                                            |
| Gemini `gemini-3.5-flash-lite`               | none: `-lite` gets no knob (`gemini-text-adapter.ts:107`)                     | nothing                                                                                                                 | All four levels accepted, default `minimal` [docs: thinking, "Gemini 3.5 & 3.1 Flash-Lite" column]                                                                                                                                                                                                                                              | Flash-Lite _does_ think, at `minimal` by default. This matches the 2026-10-01 measurement of ~0 thinking tokens. Sending `high` is valid |
| Gemini `gemini-2.*` (profile override)       | same as default                                                               | `thinkingLevel` would be sent                                                                                           | "Gemini 2.5 series models don't support `thinkingLevel`; use `thinkingBudget` instead" [docs: thinking]                                                                                                                                                                                                                                         | Bug (D9): a 2.x override likely gets a 400, which is classified `other` [unverified: exact status]                                       |
| OpenAI `gpt-6-sol`                           | Ask `low`, Explain `medium`                                                   | `reasoning.effort` (`openai-provider.ts:75-79`)                                                                         | `none`, `low`, `medium` (default), `high`, `xhigh`, `max` [docs: [gpt-6-sol](https://developers.openai.com/api/docs/models/gpt-6-sol)]                                                                                                                                                                                                          | `high` valid. `medium` equals the default                                                                                                |
| OpenAI `gpt-6-luna`                          | same                                                                          | same                                                                                                                    | same set, default `medium` [docs: [gpt-6-luna](https://developers.openai.com/api/docs/models/gpt-6-luna)]                                                                                                                                                                                                                                       | `high` valid                                                                                                                             |
| OpenAI `gpt-6.1-sol` (candidate)             | —                                                                             | —                                                                                                                       | `low`, `medium` (default), `high`, `xhigh`, `max`; `none` and `minimal` unsupported [docs: [gpt-6.1-sol](https://developers.openai.com/api/docs/models/gpt-6.1-sol)]                                                                                                                                                                            | Compatible with every value this app sends (§5.9)                                                                                        |
| Anthropic `claude-sonnet-5-5`                | Ask `low`, Explain `medium`                                                   | `output_config.effort` (`anthropic-provider.ts:88-92`); `thinking` unset, so adaptive                                   | `low`…`max`, default `high` on the Claude API. "For chat and other latency-sensitive work, start with `medium` or `low`" [docs: [effort](https://platform.claude.com/docs/en/build-with-claude/effort)]                                                                                                                                         | Explain `medium` today is _below_ the default. `high` equals the default                                                                 |
| Anthropic `claude-haiku-5-5`                 | same                                                                          | same                                                                                                                    | `low`…`max`, default `medium`. "Use `low`… for chat" [docs: effort]                                                                                                                                                                                                                                                                             | `high` valid                                                                                                                             |
| Local llama (Qwen3.5 tiers)                  | ignored                                                                       | `--reasoning off` at server start (`llama-process.ts:183-184`); only `delta.content` read (`local-provider.ts:196-204`) | —                                                                                                                                                                                                                                                                                                                                               | Sound. No inline `<think>` guard (D12)                                                                                                   |

Recaps (`recap-session.ts:168-172`) and digests (`digest.ts:177-183`) send no effort [code]. Each
provider's default applies: Gemini `medium`, OpenAI `medium`, Sonnet `high`, Haiku `medium`.

### 2.2 Usage: what the provider reports, what the app records

| Provider                                | Provider fields                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | What `toProviderUsage` records (`chat-provider.ts:115-129`)                                                                               | Problem                                                                                                                                                                                                                                                                                                                                                                              |
| --------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Gemini                                  | `promptTokenCount` includes cached tokens; `cachedContentTokenCount` is a subset of it; `candidatesTokenCount` = response candidates; `thoughtsTokenCount` = thinking; `totalTokenCount` = prompt + thoughts + candidates [docs: [UsageMetadata](https://ai.google.dev/api/generate-content#UsageMetadata)]. Thinking is billed as output [docs: thinking, Pricing]                                                                                                                                                                                                    | input = prompt ✓, output = candidates ✗, total ✓, cached ✓                                                                                | Output understates billing by the thinking tokens. `thoughtsTokenCount` is dropped (`gemini-text-adapter.ts:61-87`; the field is missing from `gemini-sdk-types.ts:39-44`) [code] (F5)                                                                                                                                                                                               |
| OpenAI (Responses)                      | `input_tokens`, which includes cached and cache-write tokens (implied by the docs' cost formula `input_tokens - cached_tokens - cache_write_tokens`); `input_tokens_details.cached_tokens`; `input_tokens_details.cache_write_tokens`, billed at 1.25× on GPT-5.6 and later; `output_tokens`, which includes reasoning (docs example: 1186 output, 1024 of them reasoning) [docs: [prompt caching](https://developers.openai.com/api/docs/guides/prompt-caching), [reasoning](https://developers.openai.com/api/docs/guides/reasoning)]                                | input ✓, output ✓, cached ✓                                                                                                               | `cache_write_tokens` is dropped by `buildResponsesUsage` in openai-base 0.12.3 [adapter: `usage.js:51-68`]. The reasoning count is surfaced by the adapter, then dropped by `toProviderUsage`                                                                                                                                                                                        |
| Anthropic                               | `input_tokens` is "only the tokens that come after the last cache breakpoint"; total input = `cache_read_input_tokens + cache_creation_input_tokens + input_tokens` [docs: [prompt caching](https://platform.claude.com/docs/en/build-with-claude/prompt-caching)]. "The token counts shown in the `usage` field of the `message_delta` event are cumulative." The docs' own examples show `message_delta.usage` both as `{"output_tokens": 15}` alone and with every input field [docs: [streaming](https://platform.claude.com/docs/en/build-with-claude/streaming)] | input = post-breakpoint only ✗; cache read ✓ if present; cache write ✗ (the adapter emits `cacheWriteTokens`, `toProviderUsage` drops it) | Input is understated by the cached prefix. The adapter reads usage **only** from `message_delta` [adapter: `text.js:860-918`; `usage.js:9-32` turns a missing `input_tokens` into `0`]. If Sonnet 5.5 sends the short shape, input reads 0 and `cachedTokens` never appears, so ADR-0007's check would wrongly read "no hits" (F4). Which shape Sonnet 5.5 sends is **[unverified]** |
| Local llama                             | none parsed                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | nothing                                                                                                                                   | Acceptable: no money is spent. Out of scope                                                                                                                                                                                                                                                                                                                                          |
| All `chat()` providers, tool round trip | one `RUN_FINISHED` per turn                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | the last turn wins (`chat-provider.ts:229`)                                                                                               | The first turn's input (the whole stable prefix) is lost from every tool-calling Ask [code]                                                                                                                                                                                                                                                                                          |

### 2.3 Prompt caching

| Provider  | Mechanism and minimum                                                                                                                                                                                                   | What breaks a hit                                                                                                                                                                                                                              | Verdict for this app                                                                                                                                                                                                                                                                                                    |
| --------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Gemini    | Implicit caching, on by default for 2.5 and newer. **Minimum 4,096 tokens on 3.8 Flash and 3.6 Flash**. Flash-Lite is not listed [docs: [caching](https://ai.google.dev/gemini-api/docs/caching)]                       | The docs say nothing about thinking level, tools or system instruction                                                                                                                                                                         | ADR-0007 and `prompt-caching-verification.test.ts` assume ~1,024. **The docs contradict that.** Whether the interview profile's stable prefix crosses 4,096 tokens is **[unverified]**                                                                                                                                  |
| OpenAI    | Automatic. Minimum 1,024 tokens on GPT-5.6 and later. The cached prefix is the full rendered context: instructions, tools, history [docs: prompt caching]                                                               | Tool changes. Effort "can change model-side reasoning instructions", which "can rewrite instructions in the hidden system instructions" [docs: prompt caching]                                                                                 | Ask→Ask should hit. Explain (different effort, no tool) likely misses the Ask's cache                                                                                                                                                                                                                                   |
| Anthropic | Explicit breakpoint on the system block (`anthropic-provider.ts:100-102`). Minimum 512 tokens on Sonnet 5.5 and Haiku 5.5. 5-minute TTL. Write 1.25×, read 0.05× on Sonnet 5.5 and 0.1× on Haiku [docs: prompt caching] | "Modifying tool definitions… invalidates the entire cache". An `output_config.effort` change "always invalidates message blocks", and its effect on the tools and system caches is "model-specific" [docs: prompt caching, invalidation table] | ADR-0031's consequence "invalidates the messages cache but not the system-prompt cache" is **contradicted by the docs** (it is model-specific). Separately, Explain sends no tool while an Ask with profile material does, so Explain cannot reuse the Ask's cache whatever the effort [code: `ask-session.ts:591-596`] |

## 3. Current behaviour, with evidence

### 3.1 Model chains [code]

- Gemini default `gemini-3.5-flash` (`reasoning-selection.ts:132`), fallbacks `gemini-3.5-flash-lite`,
  `gemini-3.6-flash` (`:148-151`). With the default requested, the chain is
  `3.5-flash → 3.5-flash-lite → 3.6-flash`. Since `3.5-flash` routes to `3.6-flash` [docs:
  deprecations], the first and last attempts hit the same backend (F1 confirmed).
- OpenAI `gpt-6-sol → gpt-6-luna` (`:202`, `:209`). Anthropic `claude-sonnet-5-5 → claude-haiku-5-5`
  (`:233`, `:241`).
- `resolveGeminiModelId` accepts any non-blank override (`:258-261`). The OpenAI and Anthropic
  resolvers accept only their own prefix (`:221-224`, `:252-255`).
- `coalesceModels` moves on when a model fails as retired, overloaded or rate-limited, or stays
  silent past its budget, and only before anything has been yielded (`chat-provider.ts:261-323`).
  The last model gets no per-model budget (`:284-285`).

### 3.2 Time budgets [code]

| Request kind | Effort   | Per-model budget (`firstChunkBudgetMs`, `chat-provider.ts:31-37`) | Outer first chunk                                         | Overall                       | Result                                                                                                                                                                                                                                   |
| ------------ | -------- | ----------------------------------------------------------------- | --------------------------------------------------------- | ----------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Live Ask     | `low`    | 6 s                                                               | 20 s (`ask-deadlines.ts:10`, `provider-stream.ts:96-102`) | 120 s (`ask-deadlines.ts:13`) | Gemini: 6 + 6 + ≥8 s for the last model. Consistent                                                                                                                                                                                      |
| Explain      | `medium` | 20 s                                                              | 60 s (`ask-deadlines.ts:20`, `ask-session.ts:651-655`)    | 120 s                         | A thinking model is abandoned at 20 s. ADR-0026 raised the outer deadline to 60 s for exactly this case, but the inner budget undoes it, so a deep Explain is usually answered by Flash-Lite (F2 confirmed)                              |
| Recap chunk  | none     | 20 s                                                              | 20 s (cloud default)                                      | 120 s                         | `withDeadlines` arms its 20 s timer before `coalesceModels` arms its own 20 s timer, so the outer timer fires first or in the same tick. **The fallback never runs** (F2 confirmed)                                                      |
| Digest       | none     | 20 s                                                              | **none**                                                  | **none**                      | `digest.ts:177-183` calls `sendToProvider` with no signal and drains it with `collectProviderResponse`. A stalled stream hangs the digest. `inFlightDigests` (`session-manager.ts:478-487`) then blocks any retry until the app restarts |
| Key test     | `low`    | no chain                                                          | 15 s (`verify-*-key.ts`)                                  | 15 s                          | Default model only (`credentials.ipc.ts:59`, `:79-86`, `:106-113`)                                                                                                                                                                       |
| Local llama  | ignored  | —                                                                 | 90 s (`ask-deadlines.ts:12`)                              | 120 s                         | Fine                                                                                                                                                                                                                                     |

**What counts as a first chunk** [code]. `runChat` forwards only text deltas, tool calls, tool
results, `done` and `error` (`chat-provider.ts:195-236`). The Anthropic and OpenAI adapters emit
`REASONING_*` events while thinking [adapter: anthropic `text.js:598-645`, `:714-735`; openai-base
`responses-text.js:346-356`], and `runChat` ignores them. The Gemini adapter emits nothing until text
or a function call arrives (`gemini-text-adapter.ts:371-429`). So the whole thinking phase counts as
silence for both the per-model budget and the outer deadline.

**A timing dependency the sibling spec owns.** The Gemini adapter never passes `abortSignal` to
`generateContentStream` (`gemini-text-adapter.ts:300-310`; the field exists in
`gemini-sdk-types.ts:70`). An attempt abandoned as "slow" therefore stops being read, but the request
may keep running, and keep billing thinking tokens, on Google's side [unverified]. Every budget below
assumes the sibling spec makes abort reach the HTTP request.

### 3.3 Gemini tool round trip [code + docs]

`processStream` reads only `text` and `functionCall` from each part (`gemini-text-adapter.ts:371-374`).
`GeminiPart` and `GeminiContentPart` have no `thoughtSignature` (`gemini-sdk-types.ts:24-27`,
`:57-62`). The SDK's own `Part` has `thought` and `thoughtSignature` [adapter: `genai.d.ts:11768-11772`].
`toGeminiContents` replays the model's function call without a signature (`:226-233`). Google's docs:
"you must pass back thought signatures during function calling, otherwise you will get a validation
error", and the error text is "Function call `<Function Call>` in the `<index>` content block is
missing a `thought_signature`" [docs: [thought signatures](https://ai.google.dev/gemini-api/docs/generate-content/thought-signatures)].
So **every Gemini Ask in which the model calls `searchProfileNotes` likely fails on the second
request with a 400**, which `classifyGeminiError` reads as `other`, so no other model is tried
(F3 confirmed in docs; the live 400 is [unverified]).

The same replay works on the other two providers: `chat()` accumulates the adapter's
`REASONING_ENCRYPTED_VALUE` signatures and replays them as `thinking` on the assistant message
[adapter: `@tanstack/ai` `activities/chat/index.js:1090-1186`], and the Anthropic and OpenAI
adapters re-emit them (`text.js:442-456`; `responses-text.js:1403-1423`). For OpenAI, gpt-6 models
are not in `openAIModelRejectsSamplingParams` [adapter: `model-meta.js:2076-2081`], so
`include: ["reasoning.encrypted_content"]` is not requested. The replay then relies on the default
`store: true` reasoning-item ids [unverified].

### 3.4 Thought text and the answer [code]

No thought text reaches an answer today. Anthropic and OpenAI reasoning arrives as `REASONING_*`
events, which `runChat` drops. Gemini sends no thought parts, because `includeThoughts` is never set.
But the Gemini adapter appends every `part.text` (`gemini-text-adapter.ts:377-397`) with no
`part.thought` check, so turning on `includeThoughts` would leak thinking into the answer.

### 3.5 Key tests [code]

- Gemini: `maxOutputTokens: 256`, `thinkingLevel: "low"` (`verify-gemini-key.ts:32-33`). "max_output_tokens
  … including thought tokens", and hitting it gives `finish_reason: MAX_TOKENS`, "output may be
  truncated or empty" [docs: thinking]. The test drains the stream and reads nothing, so an empty,
  truncated answer still reports success.
- Anthropic: `max_tokens: 32` (`verify-anthropic-key.ts:12`). Thinking "counts toward `max_tokens`"
  [docs: effort]. A `max_tokens` stop arrives as `RUN_ERROR` with code `max_tokens` [adapter:
  `text.js:889-907`], which the test turns into `ok: true` (`:45-53`).
- All three test only the default model (`credentials.ipc.ts:59`, `:79-86`, `:106-113`).

### 3.6 Error classification [code]

- Gemini: any `429` / `RESOURCE_EXHAUSTED` is `rate-limited` and moves down the chain, and the user
  is told "Try again shortly" (`gemini-text-adapter.ts:121`, `:134-139`). Forum reports show a
  project spending cap answering `429 RESOURCE_EXHAUSTED` with a "monthly spending cap" message
  ([example](https://discuss.ai.google.dev/t/gemini-api-429-monthly-spending-cap-exceeded-despite-tier-1-and-prepaid-balance/179506)).
  The exact code `enforced_spend_limit_reached` named in the audit was not found in public sources
  [unverified].
- OpenAI: `insufficient_quota` / `quota` is classified `rate-limited` (`openai-provider.ts:43`).
  Quota belongs to the account, so the fallback model fails the same way.
- Anthropic: the tool definition carries `cache_control: null` [adapter: `tools/custom-tool.js:19`].
  The SDK type allows `null` [adapter: `messages.d.ts:1134`]. Harmless, so no action.

## 4. Research: how others handle "thinking silence" for live answers

- **First-token gates separate from whole-attempt timeouts.** TrueFoundry's gateway times only the
  first chunk, falls back to the next target when it is late, cancels the upstream call, does not put
  the slow target into cooldown, and bounds the whole attempt with a separate timeout. Its advice:
  "Set the timeout above your model's normal first-token latency, not at it", because "reasoning
  models and long prompts routinely take several seconds before the first token"
  ([first-chunk gate](https://www.truefoundry.com/docs/ai-gateway/first-chunk-gate.md)). This is the
  shape `coalesceModels` + `withDeadlines` already have.
- **Idle timers that reset on content, not on keepalives.** ReqLLM separates a transport inactivity
  timeout, which pings reset, from an opt-in idle timeout that resets only on text, reasoning or
  tool content. It also has a much longer `thinking_timeout` for reasoning models
  ([ReqLLM configuration](https://repo.hex.pm/preview/req_llm/1.21.1/guides/configuration.md)).
- **Provider guidance for latency.** OpenAI: "For faster time to first visible token, ask the model
  to generate a short preamble before deeper reasoning" [docs: reasoning]. Anthropic: low effort lets
  the model "skip thinking entirely for simpler problems" [docs: effort]. Google: lower
  `thinking_level` rather than a small `max_output_tokens` [docs: thinking].

What this means here: the industry pattern is a first-visible-output gate with fallback only before
the stream opens. That is what this app has, so the work is calibration, not a new mechanism. Some
clients let reasoning progress count as liveness. That only helps where the user can see the
reasoning, and this app shows none (ADR-0031 decision 4; Gemini summaries are off). Hence D5.

## 5. Target design, item by item

Each item lists options, the strongest argument against each, and a recommendation.

### 5.1 Gemini model chain (D2, ADR-0039)

| Option                                                                                           | Strongest argument against                                                                                                                                                                             |
| ------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| A. `gemini-3.8-flash` → `gemini-3.5-flash-lite` (**owner decision, recommended**)                | 3.8 Flash answered nothing but `503` on 2026-09-28/29 (ADR-0026). Mitigated: the 6 s live budget moves to Flash-Lite quickly, and Flash-Lite is the model that answered under saturation on 2026-10-01 |
| B. `gemini-3.6-flash` → `gemini-3.5-flash-lite` (the backend the current default really reaches) | 3.6 Flash is "previous-generation" and not among the models Google recommends for new projects [docs: [models](https://ai.google.dev/gemini-api/docs/models)]                                          |
| C. A plus `gemini-3.6-flash` as a third model (open question 3)                                  | Three models stretch the invariant: Explain would need 135 s of outer first-chunk deadline at 45 s per model. And 3.6 shares demand with the alias traffic                                             |

Code: `DEFAULT_GEMINI_MODEL_ID = "gemini-3.8-flash"`, `GEMINI_FALLBACK_MODEL_IDS = ["gemini-3.5-flash-lite"]`.
Tests that pin `gemini-3.5-flash` change (`reasoning-session.test.ts`, `settings-page.test.tsx`, the
renderer's `fake-api.ts`, as ADR-0026 lists). The recorded "answered by" model for alias traffic
belongs to the sibling spec (Gemini returns `modelVersion` on each response). Leaving the alias
removes the visible symptom here.

### 5.2 Effort per request kind (D3, ADR-0040)

`ProviderRequest.reasoningEffort?: "low" | "medium" | "high"` (`provider-port.ts:71`), with one
mapping function per provider:

| Effort   | Gemini 3 Flash         | Gemini Flash-Lite          | Gemini 2.x override | OpenAI GPT-6              | Anthropic                     | Local   |
| -------- | ---------------------- | -------------------------- | ------------------- | ------------------------- | ----------------------------- | ------- |
| `low`    | `thinkingLevel: "low"` | none (default `minimal`)   | none                | `reasoning.effort: "low"` | `output_config.effort: "low"` | ignored |
| `medium` | `"medium"`             | `"medium"`                 | none                | `"medium"`                | `"medium"`                    | ignored |
| `high`   | `"high"`               | `"high"` (open question 4) | none                | `"high"`                  | `"high"`                      | ignored |
| absent   | none (avoid)           | none                       | none                | none                      | none                          | —       |

Assignment: live Ask `low` (unchanged), Explain `high`, recap `medium`, digest `medium`, key test
`low`. After this change no caller leaves effort absent.

- **Explain `high`.** Against: `high` thinks longer, so the first word comes later, and on
  Gemini/OpenAI `medium` was the default anyway. For: the owner asked for depth and accepts the wait
  (about 45 s per model). Explain is requested after the answer. `medium` added no depth on Gemini
  or OpenAI and was _below_ default on Sonnet [docs].
- **Recap `medium`.** Against: a recap is requested during a live call, so `low` would be faster.
  For: it compresses a long transcript into a checkpoint that later Asks rely on. Quality matters
  more than seconds, and the recap code already treats itself as "not latency-critical"
  (`recap-session.ts:99-100`). Open question 1.
- **Digest `medium`.** Against: nobody waits for it, so `high` is affordable. For: a 10-15 line
  factual summary is not hard reasoning. `medium` is the documented default on Gemini/OpenAI/Haiku,
  and it saves Sonnet's `high`.
- **Flash-Lite under Explain** (open question 4). Recommendation `high`: when it is reached, the
  person still asked for depth, and it is only reached when 3.8 Flash was silent for 45 s. Against:
  Flash-Lite's job is to be fast. Measured in §7.
- **Output ceilings at `high`.** Thinking counts toward every provider's output ceiling [docs:
  effort; thinking; reasoning]. Asks and Explains set none on Gemini or OpenAI [code], and the
  Anthropic adapter defaults to the model maximum when streaming: 128,000 on Sonnet 5.5 and its
  generic 64,000 on Haiku 5.5, which is missing from its catalog [adapter: `model-meta.js:500`,
  `:556-559`]. So `high` cannot hit a length stop on these paths. Only the key tests set small
  ceilings (§5.8). How a length stop is reported is the sibling spec's concern.
- **Caching consequence.** Each route keeps one constant effort, which is what Anthropic recommends
  ("vary it across workloads rather than within a conversation that relies on cache hits" [docs:
  effort]). Ask→Ask reuse is unaffected. Explain never shares the Ask's Anthropic cache anyway, because
  its tool set differs (§2.3). Recap and digest have their own system prompts. So no effort choice in
  this spec costs a cache hit that exists today.

### 5.3 Timing model (D4, D5, ADR-0040)

A single `REQUEST_TIMING` table, in `chat-provider.ts` or a new `request-timing.ts`, replaces
`firstChunkBudgetMs`'s effort switch and the scattered constants. The **request kind**, not the
effort, picks the row. `ProviderRequest` gains `kind: "ask" | "explain" | "recap" | "digest" | "key-test"`.

| Kind                                            | Effort   | Max chain | Per-model budget B (non-last models) | Last-model floor | Outer first visible F | Overall O              |
| ----------------------------------------------- | -------- | --------- | ------------------------------------ | ---------------- | --------------------- | ---------------------- |
| Live Ask (`ask`, `assist-me`, `analyze-screen`) | `low`    | 2         | 6 s                                  | 8 s              | 20 s                  | 120 s                  |
| Explain                                         | `high`   | 2         | 45 s                                 | 45 s             | 100 s                 | 180 s                  |
| Recap (per chunk)                               | `medium` | 2         | 20 s                                 | 20 s             | 45 s                  | 120 s                  |
| Digest                                          | `medium` | 2         | 30 s                                 | 30 s             | 90 s                  | 300 s                  |
| Key test (per model, in parallel)               | `low`    | 1         | —                                    | —                | 15 s                  | 15 s                   |
| Local llama, any kind                           | ignored  | 1         | —                                    | —                | 90 s                  | 120 s (Explain: 180 s) |

**Invariant**, asserted by a unit test over every row and every provider's
`1 + FALLBACK_MODEL_IDS.length`:

```
(maxChain − 1) × B + lastModelFloor ≤ F < O        and        B < F
```

Live Ask: 6 + 8 = 14 ≤ 20. Explain: 45 + 45 = 90 ≤ 100. Recap: 20 + 20 = 40 ≤ 45. Digest: 30 + 30 = 60 ≤ 90.
The test reads the real fallback constants, so adding a third Gemini model (open question 3) fails
it until the row changes.

- **Explain at 45 s per model.** Against: 45 s of silence is long, and a model that is saturated
  rather than thinking wastes all of it. For: it is the owner's number, and Explain is opt-in. D5's
  acceptance log measures how often the wait is saturation, which is what a two-phase budget would
  fix.
- **Recap 20 / 45 s.** It fixes the dead fallback. Against: a recap that falls back takes up to 45 s
  per chunk. That is acceptable for a background-ish job that shows progress.
- **Digest gets deadlines and a signal.** The _mechanism_ (an `AbortSignal` from `session-manager.ts`
  and the shared deadlines around the digest's provider call) is the stream-reliability spec's D10.
  This spec owns only the _values_ in the Digest row. If that spec has not chosen how the digest
  reaches the deadlines, the preferred option here is to move `withDeadlines` (pure, injectable
  timers, `ask-deadlines.ts:59-135`) into `@invisible-assistant/overlay-core`, which has no Electron
  dependency (`no-electron-dependency.test.ts` guards that). The alternative is to inject a "send with
  deadlines" function through `RunDigestDeps`. Against the move: it carries a file across a package
  boundary, though the move is mechanical.
- **D5, silence = no visible output.**
  - Option A, _thinking counts as silence_ (**recommended**). For: it is what the person experiences.
    It is uniform across providers, because Gemini emits nothing while thinking. Against: a healthy
    model that is still thinking is abandoned, and the tokens it spent are paid for nothing.
  - Option B, _a provider "still thinking" signal extends the budget_. Against: the signal exists on
    Anthropic and OpenAI but not on Gemini (no `includeThoughts`), so behaviour would differ by
    provider. And it extends silence the person can see.
  - Option C, _two-phase: an "accepted" budget for falling back early on a saturated model, then the
    visible budget_. Against: it needs a new per-attempt signal from every adapter (Gemini: when
    `generateContentStream` resolves, i.e. headers; Anthropic: `message_start`; OpenAI:
    `response.created`), and its values are unknown.

  Recommendation: ship A, and log the acceptance time per attempt (`provider.attempt.acceptedMs`) so
  the measurement can decide whether C is worth building. This is what the 17 s `503` of 2026-10-05
  needed: an accept budget would have caught it at 4 s.

### 5.4 Usage accounting (D6, D7, ADR-0041)

```ts
// provider-port.ts — semantics stated in the doc comment, not only in names
export interface ProviderUsage {
  inputTokens: number;       // every input token billed for this run: uncached + cache read + cache write
  outputTokens: number;      // every output token billed: visible + reasoning
  totalTokens: number;
  cachedTokens?: number;     // subset of inputTokens read from a cache
  cacheWriteTokens?: number; // subset of inputTokens written to a cache
  reasoningTokens?: number;  // subset of outputTokens spent thinking, when the provider reports it
  turns?: number;            // provider calls summed into this record (tool round trips)
}
```

Per provider, normalized in one place each:

- **Gemini.** `outputTokens = candidatesTokenCount + (thoughtsTokenCount ?? 0)`,
  `reasoningTokens = thoughtsTokenCount`. `totalTokens` stays `totalTokenCount`, which already
  includes thoughts [docs]. Add `thoughtsTokenCount` to `GeminiUsageMetadata`.
- **OpenAI.** Already totals. Map `completionTokensDetails.reasoningTokens` to `reasoningTokens`.
  `cacheWriteTokens` stays absent, because openai-base 0.12.3 drops `cache_write_tokens` [adapter].
  This is a known gap: `null` in the log, never `0`.
- **Anthropic.** `inputTokens = input + cacheRead + cacheWrite`, `cacheWriteTokens = cacheWrite`,
  with `totalTokens` recomputed from the corrected input. Plus D7, the source fix:
  - Options: (a) wrap the real SDK client passed through `createAnthropicChatWithClient` (already
    the test seam, `anthropic-provider.test.ts:196-232`). The wrapper tees the event stream,
    remembers `message_start.message.usage`, and fills any input/cache field missing from the final
    `message_delta.usage` (documented as cumulative). (b) `bun patch` the adapter. (c) Upgrade the
    adapter, which is blocked: 0.19.5+ needs `@tanstack/ai` 0.65+ (ADR-0031 decision 3). (d) A
    hand-written Anthropic adapter, as for Gemini.
  - Recommend **(a)**: about 40 lines at a seam already exercised by tests, with no fork to maintain.
    Against (a): it depends on the adapter calling `client.beta.messages.create` and iterating the
    raw events [adapter: `text.js:104-117`]. A unit test with the fake client pins that.
- **Tool turns.** `runChat` sums each field across `RUN_FINISHED` events and sets `turns`.
  "Unreported" stays distinct from zero: the sum is absent only if _no_ turn reported usage.
  If some turns did not report, the record carries `partial: true` in the log (not in the type).
- **Log fields.** `ask.finished`, `explain.finished` and `recap.chunk_finished` add
  `cacheWriteTokens`, `reasoningTokens` and `turns`, each `null` when absent, never `0`.

### 5.5 Gemini thought signatures and the thought guard (D8)

- Extend `GeminiPart` / `GeminiContentPart` with `thought?: boolean` and `thoughtSignature?: string`.
- `processStream`: skip any part with `thought === true` before the text branch (the leakage guard).
  When a `functionCall` part carries `thoughtSignature`, store it in an adapter-instance
  `Map<toolCallId, signature>`. One adapter instance serves every turn of one `chat()` run
  (`gemini-provider.ts:59-66`), so the map survives the round trip.
- `toGeminiContents`: when replaying an assistant `toolCalls` entry, put the stored signature on the
  `functionCall` part. Only the first call of a parallel set carries one, and that is the rule
  Google states [docs].
- Alternative: emit the signature as `TOOL_CALL_START` metadata and let `chat()` carry it on
  `toolCalls[].metadata`, as openai-base does with `itemId`. Against: it depends on the engine
  preserving adapter metadata, which is an internal detail. The instance map depends on nothing
  outside the adapter. Recommended: the instance map.
- Not used: Google's `skip_thought_signature_validator` dummy value [docs]. It exists for traces
  transferred from another model, and using it here would hide a real bug.

### 5.6 Gemini override validation (D9)

`resolveGeminiModelId` takes an override only if it matches `/^gemini-/i`, otherwise the default,
with a `provider.model_override` warning as local reasoning already logs (`reasoning-provider.ts:355-362`).
`geminiThinkingLevel` returns `undefined` for `/^gemini-(1|2)\./`. Against: ADR-0026 rejected a
closed catalog. A prefix rule is not a catalog, and it is the same rule OpenAI and Anthropic already
use.

### 5.7 Spending caps and quotas (D10)

- Gemini: a `429` whose message mentions a spending cap (`/spending cap|spend(ing)? limit|billing/i`)
  classifies as `other`, so no other model is tried. Message: "Gemini has reached the spending
  limit set for this project. Raise it in Google AI Studio, then try again."
- OpenAI: `insufficient_quota` classifies as `other`. Message: "OpenAI says this account is out of
  credit. Check billing at platform.openai.com."
- Against: a regex that misfires on an ordinary per-model 429 would lose a fallback that might have
  answered. The patterns are narrow, ADR-0027 logs the raw error either way, and the measurement
  will show misfires.

### 5.8 Key tests (D11)

- Success requires at least one visible text character within the timeout. Gemini
  `maxOutputTokens: 1024`, Anthropic `max_tokens: 1024`, both at `low`. A `max_tokens` cut-off with
  no text is a failure that says so ("the key works but the model ran out of room before answering").
  Cost per test stays well under a cent at the listed output prices.
- Test every model in the chain, in parallel, with a 15 s timeout each. Show one row per model:
  default ✓ or ✗; fallback ✓ or ⚠ (open question 6). The result lists the models tested.
- Against parallel fallback tests: a transient `503` on a fallback at test time looks alarming.
  Mitigation: the warning wording ("busy right now; used only when the main model fails").

### 5.9 OpenAI default (open question 2, no decision)

`gpt-6.1-sol` costs the same as `gpt-6-sol` ($2 / $10), has cheaper cache reads ($0.10 vs $0.20),
accepts every effort this app sends, and the `gpt-6-sol` page itself points to it [docs]. The
adapter already knows the id [adapter: `model-meta.js:1264`]. Recommendation: adopt it after one
live Test, as a one-line constant change that amends ADR-0030 decision 2. Against: ADR-0030's model
was the owner's comparison baseline, and changing it mid-comparison muddies that comparison.

### 5.10 Local llama (D12)

Keep `--reasoning off` and `delta.content` only. Add a guard in `local-provider.ts`: if the
accumulated content starts with `<think>`, hold output until `</think>`, then drop that block. If the
closing tag never comes, report an error. Against: unreachable with today's Qwen3.5 tiers, so it is
code that never runs. For: one catalog addition would make it reachable, and a leak would be invisible
until the answer reached the screen.

## 6. Leakage requirement

Invariant, tested per provider: **no reasoning content reaches `text-delta`, `done.text` or the
evidence snapshot.** The tests feed each adapter a stream containing reasoning (Gemini
`thought: true` parts, Anthropic `thinking_delta`, OpenAI `response.reasoning_summary_text.delta`,
local `<think>`) and assert the visible text excludes it.

## 7. Live measurement plan

Nothing in §5 that is a number is final until this runs. The owner runs it. No step needs this repo's
agents to hold a key.

**Preconditions.** Build the branch with PRs 1-4 merged in a worktree, not the main checkout. Before
trusting any result, check that the app process started after the build (the lesson in ADR-0026's
2026-09-29 amendment).

**Protocol A: in-app, per provider** (`gemini`, `openai`, `anthropic`, `local-llama`), on the
`interview` profile, using the four smoke questions:

1. Settings → that provider → **Test**. Record each chain model's result.
2. Start a session. Ask Q1, Q2, Q3, Q4 about 30 s apart, then ask Q1 again. That is five Asks within
   Anthropic's 5-minute cache TTL. To exercise the tool path, one Ask should name a detail only in the
   profile's notes, so that `searchProfileNotes` is called.
3. Explain the answers to Q1 and Q3.
4. Run one Recap, then close the session (digest).
5. Repeat the whole run three times on different days, so each cell has n = 12 Asks.

**Protocol B: effort sweep outside the app** (env-gated vitest, `bun run test:reasoning-probe`,
skipped without keys like `prompt-caching-verification.test.ts`). For each chain model of each
cloud provider and each effort in `low`, `medium`, `high`: send the interview profile's real stable
prefix plus each question, n = 3, and print time to first visible token, time to accept, tokens,
and cache counters. This also replaces ADR-0007's Gemini-only test with all three providers.

**Log fields to read** (`<userData>/logs/desktop-<date>.jsonl`):

| Question                    | Fields                                                                                                                                                                                 |
| --------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Time to first visible token | `ask.first_chunk.ms` minus `ask.barrier.ms` (new field `providerMs` in PR 4 removes the subtraction); `explain.first_chunk.ms`                                                         |
| Fallback rate and cause     | `provider.fallback` (`model`, `nextModel`, `reason`), `provider.answered_by`                                                                                                           |
| Saturated or thinking? (D5) | new `provider.attempt` (`model`, `effort`, `acceptedMs`, `firstVisibleMs`, `outcome`)                                                                                                  |
| Billing                     | `ask.finished` `inputTokens`, `outputTokens`, `reasoningTokens`, `turns`                                                                                                               |
| Cache                       | `cachedTokens` > 0 on Asks 2-5; `cacheWriteTokens` on Ask 1 (Anthropic); `systemPromptChars` from `ask.started` to estimate prefix size against the 4,096 / 1,024 / 512-token minimums |
| Thought signature fix       | the tool-calling Ask on Gemini ends in `ask.finished` with `turns: 2`, not `gemini.chatStream` 400                                                                                     |

**Decision rules.** Live B = clamp(p90 of first-visible time of the default model at `low` + 2 s, 6 s,
10 s), per provider. Then re-check the invariant; F may need to grow. Explain B = min(45 s,
p90 at `high` + 10 s). Build option C of D5 if more than a quarter of fallbacks show
`acceptedMs` > 4 s. Caching: if Ask 5 shows no read while the prefix exceeds the provider's minimum,
follow ADR-0007's fallback placement and record the result in ADR-0007's status.

**Only this measurement can settle:**

- the first-visible-token time per provider, model and effort, so every B and F in §5.3;
- whether Sonnet 5.5 at `low` fits 6 s, or most live Anthropic answers go to Haiku (open question 5);
- whether Sonnet 5.5's `message_delta` carries input and cache fields (D7 is needed either way, but
  the size of today's under-count depends on it);
- whether each provider actually caches the stable prefix, and whether the interview prefix crosses
  Gemini 3.8 Flash's 4,096-token minimum;
- whether a thinking-level change affects Gemini's implicit cache (undocumented);
- whether Flash-Lite at `high` is fast enough to be Explain's fallback (open question 4);
- whether the Gemini signature fix removes the 400, and whether OpenAI's tool round trip works with
  default `store` and no `encrypted_content`;
- how often `gemini-3.8-flash` is saturated now, which is the reopen condition of ADR-0039;
- whether option C of D5 is worth building.

## 8. Test plan by file

| File                                                                                                                  | Tests to add or change                                                                                                                                                                                                                                                                                                         |
| --------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `packages/overlay-core/src/reasoning-selection.test.ts`                                                               | Gemini default and chain `[3.8-flash, 3.5-flash-lite]`; `resolveGeminiModelId` rejects `gpt-*`, `claude-*` and blank, and accepts `gemini-*`                                                                                                                                                                                   |
| `packages/overlay-core/src/provider-port.test.ts`                                                                     | `ProviderUsage` semantics; `collectProviderResponse` passes the new fields through                                                                                                                                                                                                                                             |
| `packages/overlay-core/src/digest.test.ts`                                                                            | digest sends `medium` and `kind: "digest"`; a never-yielding port fails the attempt at F; an aborted signal ends the digest with no history write                                                                                                                                                                              |
| `packages/overlay-core/src/deadlines.test.ts` (moved from `ask-deadlines.test.ts`)                                    | unchanged cases, new path                                                                                                                                                                                                                                                                                                      |
| `apps/desktop/src/main/ai/request-timing.test.ts` (new)                                                               | the invariant over every row × every provider's max chain; `B < F < O`                                                                                                                                                                                                                                                         |
| `apps/desktop/src/main/ai/chat-provider` (via `gemini-provider.test.ts`)                                              | usage summed over two `RUN_FINISHED`; `turns`; absent stays absent; fallback after B; last model bounded only by F                                                                                                                                                                                                             |
| `apps/desktop/src/main/ai/gemini-text-adapter.test.ts`                                                                | `thoughtsTokenCount` → output and reasoning; `thought: true` part never yields text; `thoughtSignature` captured from a streamed `functionCall` part and replayed on the second request's `functionCall`; no `thinkingConfig` for `gemini-2.5-*`; `high` passes through; Flash-Lite gets nothing at `low` and `high` at `high` |
| `apps/desktop/src/main/ai/gemini-provider.test.ts`                                                                    | spending-cap 429 is not retried on the next model and gets its own message                                                                                                                                                                                                                                                     |
| `apps/desktop/src/main/ai/openai-provider.test.ts`                                                                    | `high` → `reasoning.effort: "high"`; `insufficient_quota` not retried; reasoning tokens mapped                                                                                                                                                                                                                                 |
| `apps/desktop/src/main/ai/anthropic-provider.test.ts`                                                                 | `high` → `output_config.effort: "high"`; usage wrapper: `message_start` input/cache plus a short `message_delta` gives full totals; a full `message_delta` is not double-counted; `cacheWriteTokens` kept                                                                                                                      |
| `apps/desktop/src/main/ai/ask-session.test.ts`                                                                        | Explain sends `high` and `kind: "explain"` with the Explain row's deadlines; Ask unchanged                                                                                                                                                                                                                                     |
| `apps/desktop/src/main/ai/recap-session.test.ts`                                                                      | recap sends `medium`; with a silent first model, the fallback model answers before F (fails today)                                                                                                                                                                                                                             |
| `apps/desktop/src/main/ai/verify-gemini-key.test.ts`, `verify-anthropic-key.test.ts`, new `verify-openai-key.test.ts` | no visible text → failure; `max_tokens` cut-off with no text → failure with its own message; every chain model tested; a fallback failure is a warning                                                                                                                                                                         |
| `apps/desktop/src/main/reasoning/local-provider.test.ts`                                                              | leading `<think>…</think>` dropped; an unterminated one is an error                                                                                                                                                                                                                                                            |
| `apps/desktop/src/main/ai/prompt-caching-verification.test.ts`                                                        | thresholds per provider from current docs (Gemini 4,096; OpenAI 1,024; Anthropic 512); reads cache read and write on all three; still env-gated                                                                                                                                                                                |
| `apps/desktop/src/main/ai/reasoning-probe.test.ts` (new, env-gated)                                                   | Protocol B                                                                                                                                                                                                                                                                                                                     |

## 9. Implementation order: independently shippable PRs

| PR  | Content                                                                                                                                                                     | Depends on                                                                          | ADR        |
| --- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------- | ---------- |
| 0   | This spec and ADRs 0038-0041 (docs only)                                                                                                                                    | —                                                                                   | 0038-0041  |
| 1   | Gemini chain to `[3.8-flash, 3.5-flash-lite]`; `gemini-*` override rule; no knob for 2.x                                                                                    | —                                                                                   | 0039       |
| 2   | Gemini `thoughtSignature` replay and `thought` guard; local `<think>` guard; leakage tests                                                                                  | —                                                                                   | none       |
| 3   | Usage: `ProviderUsage` fields, Gemini thoughts, OpenAI reasoning, Anthropic client wrapper, summing over turns, log fields                                                  | —                                                                                   | 0041       |
| 4   | `high` effort, request kind, `REQUEST_TIMING` with the invariant test, recap/digest effort, the Digest row's values, `provider.attempt` log with `acceptedMs`, `providerMs` | sibling spec's D1 (abort reaches the network) and D10 (digest signal and deadlines) | 0040       |
| 5   | Key tests: visible text required, every chain model                                                                                                                         | 1                                                                                   | none       |
| 6   | Spending-cap and quota classification                                                                                                                                       | —                                                                                   | none       |
| 7   | After measurement: tune B/F; option C of D5 if the rule fires; ADR-0007 status with the numbers; open questions 2-5 resolved                                                | 1-4, measurement                                                                    | amend 0040 |

PRs 1, 2, 3 and 6 can land in any order. PR 4 is the only one that changes user-visible timing.

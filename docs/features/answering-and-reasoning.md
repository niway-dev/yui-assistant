---
title: Answering and reasoning
description: The answering registry, provider selection and fallback, local and BYOK model handling, stream contracts and the generated registry reference.
lastVerified: 2026-12-31
paths:
  - apps/desktop/src/main/ai
  - apps/desktop/src/main/reasoning
  - apps/desktop/src/main/ipc/ask.ipc.ts
  - apps/desktop/src/main/ipc/llm-models.ipc.ts
  - packages/overlay-core/src/reasoning-selection.ts
  - packages/overlay-core/src/reasoning-session.ts
  - packages/overlay-core/src/provider-port.ts
  - packages/overlay-core/src/payload.ts
  - packages/overlay-core/src/stream-deadlines.ts
  - packages/domain/src/answering
  - apps/desktop/src/shared/models/llm-catalog.json
  - apps/desktop/src/shared/models/llm-catalog.ts
  - apps/desktop/src/shared/types/answering.ts
  - apps/desktop/src/renderer/src/features/answering
  - scripts/answering-registry-doc.ts
  - docs/reference/answering-registry.md
---

## What it does

Yui answers Asks, explanations, recaps and post-session digests through one typed answering
registry: local models on this Mac, BYOK cloud providers with the person's own keys, or Yui Cloud
(coming soon). Every surface and main-process validator reads the same tree, so unavailable or
coming-soon choices are explained and refused consistently. Local is the default; confidential
profiles always answer locally; a chosen provider never silently calls another one.

## How it works

- `packages/domain/src/answering/` defines tiers (`CLOUD`, `LOCAL`, `BYOK`), vendors (`YUI`,
  `GEMINI`, `OPENAI`, `ANTHROPIC`, `LLAMA_CPP`), models and effort as const objects with `*_INFO`
  maps and guards; pure `allowedChoices` derives what surfaces draw and main accepts.
- CLOUD is `coming-soon`; LOCAL and BYOK are `available`. BYOK defaults: `gemini-3.8-flash`
  (fallback `gemini-3.5-flash-lite`), `gpt-6.1-sol` (`gpt-6-luna`), `claude-sonnet-5-5`
  (`claude-haiku-5-5`). A stored coming-soon choice stays disabled and runs on LOCAL instead.
- Local models come from `llm-catalog.json` (Qwen3.5 4B default, 9B, 2B, then Phi-3.5/Llama) with
  pinned sources, hashes and `minMemoryGb`; `llm-models.ipc.ts` suggests the largest fitting model
  on first run and never rewrites a stored selection.
- `AnswerPreferences` carries `version`, `tier`, `vendor`, `modelId`, `localModelId`, optional
  `byokVendor`, `options` and `recap`; `readStoredAnswerPreferences` corrects stale fields and logs.
- Every answer, local or cloud, runs through `@tanstack/ai` 1.x (`runChat`/`chat()`), pinned exact:
  `@tanstack/ai` 1.16.0, `@tanstack/ai-openai` 1.5.0, `@tanstack/ai-anthropic` 1.4.2. Local uses
  `createOpenaiChatCompletions` (`maxRetries: 0`) with `thinkGuardMiddleware`
  (`main/reasoning/think-guard.ts`), reports token usage, keeps the pre-call image barrier, and has
  no tools yet. `GeminiTextAdapter` stays custom for now: `@tanstack/ai-gemini` 1.8.0 maps safety
  finishes to `content_filter`, but adoption waits on scope and unverified error status handling.
- `reasoning-provider.ts` maps tier/vendor/model to an adapter; confidential marks force LOCAL
  before any cloud adapter is built. Fallback stays inside the chosen provider's model chain
  (retired, overloaded or rate-limited before text); a profile `model:` override applies only with
  that vendor's prefix. Local uses request-owned `llama-server` (`local-provider.ts`), stopped in
  `finally`, serialized across Ask/Recap/digest, `--reasoning off`, 8192 context, 90 s first-chunk
  and 120 s overall deadlines (cloud 20 s first chunk, Explain 60 s); startup reaps orphans.
- Effort travels as `chat({ reasoning: { level, summary: false } })` (OpenAI `reasoning.effort`,
  Anthropic `output_config.effort` with adaptive thinking); the tool loop keeps 1.x's default
  5-round cap. Anthropic reports complete billed usage, maps refusal to `blocked`, and maps
  `incomplete-stream` to overloaded: cut before text falls back to Haiku, cut after text errors.
- Provider streams follow the terminal contract (`provider-port.ts`, `provider-stream.ts`): `done`
  names the answering model; empty/blocked completions become errors; aborted streams synthesise
  `cancelled`. Raw errors are logged before friendly text. `ProviderUsage` sums billed totals over
  turns, absent when unreported. Interrupted answers keep shown text as `interrupted`.
- Effort defaults by request kind: `shortAnswer`/`keyTest` low, `explanation` high, `recap`/`digest`
  medium. `firstChunkBudgetMs` gives `low` 6 s and all else 20 s; the per-kind table is not built.
  `scripts/answering-registry-doc.ts` renders `docs/reference/answering-registry.md`.
- Prompt-caching verification exists per provider, skips without keys, and is not recorded as run.

## Decisions

- **One typed registry tree drives every surface and validator; Cloud is coming-soon, BYOK is
  available.** _Why:_ one definition prevents renderer/main disagreement and replaces a combination
  matrix. _Rejected:_ separate booleans, enum/JSON catalogs, or hiding BYOK while Cloud is absent.
  _Reopen when:_ Yui Cloud ships, a vendor/model is added, or the website needs more from the domain.
- **The chosen provider is the only provider called; fallback stays inside its model chain.** _Why:_
  confidentiality and explicit choice cannot be overridden by availability fallback, while a live
  call should survive one saturated model. _Rejected:_ falling back to another vendor or tier.
  _Reopen when:_ a chain cannot answer a live call and the owner chooses cross-provider fallback.
- **Every answer uses TanStack AI 1.x via `runChat`/`chat()`, with Gemini still custom.** _Why:_ one
  stream translation, effort mapping, tool loop and usage shape across local and cloud, with exact
  pins preventing drift. _Rejected:_ hand-rolled per-provider streams, or adopting
  `@tanstack/ai-gemini` before scope and error status handling are verified. _Reopen when:_ a
  follow-up evaluates Gemini, a TanStack upgrade changes wire fields, or local tools are measured.
- **Local reasoning is request-owned `llama-server`, serialized, `--reasoning off`, 8K context,
  memory-suggested.** _Why:_ no idle process holds memory, thinking defaults produced empty answers,
  and bounded context fits 8 GB machines. _Rejected:_ a shared server, rewriting stored tiers, or
  128K context. _Reopen when:_ measured quality/speed calls for another context or selection policy.
- **Provider errors log raw before a friendly message; caching is never assumed until verified;
  usage means billed totals over all turns.** _Why:_ logs need detail while UI must not leak keys
  or invent costs. _Rejected:_ friendly-only errors, assumed caching, or only the last turn's
  usage. _Reopen when:_ a provider's caching/usage format changes or a live run adds numbers.
- **Interrupted answers are kept; one terminal event is sent after persistence; streams follow the
  terminal contract.** _Why:_ shown text must not vanish, the UI needs one end state, and save
  failures must not report success. _Rejected:_ discarding partials, `done` before saving, or empty
  success. _Reopen when:_ a new outcome kind or streaming protocol is added.
- **Effort is a per-request-kind model option; the reference page is generated and checked.** _Why:_
  effort belongs to the model, defaults to the request kind, and generated tables cannot drift.
  _Rejected:_ hardcoded effort per path or hand-written table. _Reopen when:_ effort becomes
  user-editable, defaults change, or the generated-doc trial gets in the way.
- **Cloud stays "Coming soon" and stored cloud selections run on Local; metering/billing is not
  built.** _Why:_ the hosted model does not exist, so a Cloud answer would mislead. _Rejected:_ a
  selector with no backend or charging before a gateway/credit ledger exists. _Reopen when:_ the
  hosted model and its credit accounting ship.

## Gotchas

- Never add a cross-provider fallback; a missing local model fails with an instruction rather than
  quietly using a configured cloud key. Confidential marks override even for digests.
- A stored CLOUD choice stays in preferences but runs on Local; UI shows it disabled, main refuses.
- The per-kind timing table is not implemented: Explain's `high` effort still gets 20 s per model
  before fallback; only `low` gets 6 s. Do not claim the table is live.
- Caching verification has not been run live (tests skip without keys); Anthropic marks a cache
  breakpoint and reports complete billed usage, but that is not proof of a cache hit.
- Scrub API keys (`api-key-scrub.ts`) before persisting provider errors; raw details stay in JSONL.
- The generated registry reference carries `decidedBy`; regenerate with `bun run docs:answering`
  after any registry change (`verify:shared` checks it).

---
title: Answering and reasoning
description: The answering registry, provider selection and fallback, local and BYOK model handling, stream contracts and the generated registry reference.
lastVerified: 2026-12-30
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
registry: Local models on this Mac, BYOK cloud providers with the person's own keys, or Yui Cloud
(coming soon). Every surface and main-process validator reads the same tree, so unavailable or
coming-soon choices are explained and refused consistently. Local is the default; confidential
profiles always answer locally; a chosen provider never silently calls another one.

## How it works

- `packages/domain/src/answering/` defines four axes as const objects with `*_INFO` maps and guards:
  tier (`CLOUD`, `LOCAL`, `BYOK`), vendor (`YUI`, `GEMINI`, `OPENAI`, `ANTHROPIC`, `LLAMA_CPP`),
  model and model options (effort). A pure `allowedChoices(preferences, entitlement)` tree derives
  what surfaces draw and main accepts; statuses are `available`, `coming-soon` and `disabled`.
- CLOUD is `coming-soon`; LOCAL and BYOK are `available`. BYOK offers three vendors with one default
  model each: `gemini-3.8-flash` (fallback `gemini-3.5-flash-lite`), `gpt-6.1-sol` (fallback
  `gpt-6-luna`), `claude-sonnet-5-5` (fallback `claude-haiku-5-5`). A stored coming-soon choice is
  kept and drawn disabled, but runs on LOCAL with the local catalog model.
- Local models come from `src/shared/models/llm-catalog.json`: Qwen3.5 4B (default), 9B and 2B,
  then older Phi-3.5/Llama entries, with pinned sources, hashes and `minMemoryGb`.
  `llm-models.ipc.ts` suggests the largest Light/Balanced model fitting the machine's memory and
  preselects it on first run; it never rewrites a stored selection.
- `AnswerPreferences` carries `version`, `tier`, `vendor`, `modelId`, `localModelId`, optional
  `byokVendor`, `options` and `recap`. `readStoredAnswerPreferences` corrects stale fields (e.g. a
  stale recap model or disagreeing `byokVendor`) and logs it; there is no migration from
  `reasoningMode`.
- `main/ai/reasoning-provider.ts` maps tier/vendor/model to an adapter. Confidential profile/session
  marks force LOCAL before any cloud adapter is built. Fallback stays inside the chosen provider's
  model chain (retired, overloaded or rate-limited before text); a profile `model:` override is
  used only with that vendor's prefix. Local uses `llama-server` owned by the request
  (`main/reasoning/local-provider.ts`), spawned on demand, stopped in `finally`, serialized across
  Ask/Recap/digest, `--reasoning off`, 8192 context, 90 s first-chunk and 120 s overall deadlines
  (cloud 20 s first chunk, Explain 60 s). Startup reaps orphans.
- Provider streams follow a terminal contract (`provider-port.ts`, `provider-stream.ts`): `done`
  carries the answering model; empty/blocked completions become errors; an aborted stream has no
  terminal and the caller synthesises `cancelled`. Raw errors are logged before a friendly message.
  `ProviderUsage` means billed totals summed over turns, absent when unreported (null, never 0).
- An ask has one terminal event, logged by main after persistence. Interrupted answers keep shown
  text with an `interrupted` outcome (no evidence snapshot, not explainable). Model ids (`modelId`,
  optional `requestedModelId`) are recorded.
- Effort defaults come from the registry per request kind: `shortAnswer` low, `explanation` high,
  `recap` medium, `digest` medium, `keyTest` low. Settings draws no effort selects; onboarding shows
  two disabled "Coming soon" selects. The per-kind timing table is not implemented:
  `firstChunkBudgetMs` gives `low` 6 s and everything else 20 s.
- `scripts/answering-registry-doc.ts` renders `docs/reference/answering-registry.md`;
  `bun run docs:answering --check` runs in `verify`. Prompt-caching verification exists per provider
  but is skipped without keys and not recorded as run.

## Decisions

- **One typed registry tree drives every surface and validator; Cloud is coming-soon, BYOK is
  available.** _Why:_ one definition prevents renderer/main disagreement and a statused tree
  replaces a combination matrix. _Rejected:_ separate mode booleans, enum/JSON catalogs, or hiding
  BYOK while Cloud is absent. _Reopen when:_ Yui Cloud ships, a vendor/model is added, or the website
  needs more than tiers from the domain package.
- **The chosen provider is the only provider called; fallback stays inside its model chain.** _Why:_
  confidentiality and explicit choice cannot be overridden by availability fallback, while a live
  call should survive one saturated model. _Rejected:_ falling back to another vendor, local to
  cloud or cloud to local. _Reopen when:_ a chain cannot answer a live call and the owner
  deliberately chooses cross-provider fallback.
- **Local reasoning is request-owned `llama-server`, serialized, `--reasoning off`, 8K context, with
  a memory-based suggestion.** _Why:_ no idle process holds memory, thinking defaults produced
  empty answers, and a bounded context fits 8 GB machines. _Rejected:_ a shared server, rewriting
  stored tiers, or the native 128K context. _Reopen when:_ a measured quality/speed tradeoff calls
  for a different context or selection policy.
- **Provider errors are logged raw before a friendly message; prompt caching is never assumed until
  verified; usage means billed totals over all turns.** _Why:_ logs need actionable detail while UI
  must not leak keys or invent costs. _Rejected:_ friendly-only errors, assumed caching, or only
  the last turn's usage. _Reopen when:_ a provider's caching/usage format changes or a live run
  records new numbers.
- **Interrupted answers are kept; one terminal event is sent after persistence; provider streams
  follow the terminal contract.** _Why:_ shown text must not vanish, the UI needs one end state, and
  save failures must not report success. _Rejected:_ discarding partials, emitting `done` before
  saving, or treating empty completions as success. _Reopen when:_ a new outcome kind or streaming
  protocol is added.
- **Effort is a per-request-kind model option from the registry; the reference page is generated and
  checked.** _Why:_ effort choices belong to the model, defaults to the request kind, and generated
  tables cannot drift. _Rejected:_ hardcoded effort per path or a hand-written table. _Reopen when:_
  effort becomes user-editable, defaults change, or the generated-doc trial gets in the way.
- **Cloud answers remain "Coming soon" and stored cloud selections run on Local; metering/billing
  is not built.** _Why:_ the hosted model does not exist, so a Cloud answer would mislead.
  _Rejected:_ a Cloud selector with no backend, or charging before a gateway/credit ledger exists.
  _Reopen when:_ the hosted model and its credit accounting ship.

## Gotchas

- Never add a cross-provider fallback; a missing local model fails with an instruction rather than
  quietly using a configured cloud key. Confidential marks override even for digests.
- A stored CLOUD choice stays in preferences but runs on the local default until CLOUD is available;
  the UI shows it disabled and main refuses it as runnable.
- The per-kind timing table is not implemented: Explain's `high` effort still gets 20 s per model
  before fallback; only `low` gets 6 s. Do not claim the table is live.
- Caching verification has not been run live (tests skip without keys); Anthropic marks a cache
  breakpoint and `anthropic-usage.ts` sums usage, but that is not proof of a cache hit.
- Scrub API keys (`api-key-scrub.ts`) before persisting provider errors; raw details stay in JSONL.
- The generated registry reference carries `decidedBy` values; regenerate with
  `bun run docs:answering` after any registry change (`verify:shared` checks it).

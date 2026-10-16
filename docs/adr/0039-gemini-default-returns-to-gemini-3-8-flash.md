# ADR 0039 — The Gemini default returns to `gemini-3.8-flash`, with Flash-Lite as its only fallback

- **Status:** accepted (2026-10-13). Owner decision, recorded by the spec
  `docs/specs/2026-10-13-thinking-models-and-timing.md` (D2). Implemented: `DEFAULT_GEMINI_MODEL_ID =
"gemini-3.8-flash"` and `GEMINI_FALLBACK_MODEL_IDS = ["gemini-3.5-flash-lite"]` in
  `packages/overlay-core/src/reasoning-selection.ts` (commit `88667bf`). Live Test of
  `gemini-3.8-flash` not yet run.
- **Date:** 2026-10-13
- **Amends:** ADR-0026, its 2026-09-29 amendment (default `gemini-3.5-flash`) and its 2026-09-30
  and 2026-10-05 amendments (the chain `3.5-flash → 3.5-flash-lite → 3.6-flash`).

## Context

ADR-0026 moved the default from `gemini-3.8-flash` to `gemini-3.5-flash` on 2026-09-29, because every
recorded call to 3.8 Flash on 2026-09-28 and 2026-09-29 returned `503 UNAVAILABLE`. It then gave the
default a chain: Flash-Lite, then `gemini-3.6-flash`.

Google's deprecations page now says `gemini-3.5-flash` "is not shutting down and automatically routes
API requests to `gemini-3.6-flash`"
([deprecations](https://ai.google.dev/gemini-api/docs/deprecations), fetched 2026-10-13). The models
page no longer lists 3.5 Flash. It marks `gemini-3.8-flash` "New Stable" and says "For any new
projects, use our latest models: 3.5 Flash-Lite or 3.8 Flash"
([models](https://ai.google.dev/gemini-api/docs/models)). So the current chain calls the
`gemini-3.6-flash` backend first and last, and the log names `gemini-3.5-flash` for answers that 3.6
produced.

**Reopen condition check.** ADR-0026's 2026-09-29 amendment reopens "when Google retires the 3.5
generation". `gemini-3.5-flash` is not retired, but it no longer names a model of its own, which
meets the condition in substance. The owner's decision does not depend on that reading.

## Decision

1. `DEFAULT_GEMINI_MODEL_ID = "gemini-3.8-flash"`.
2. `GEMINI_FALLBACK_MODEL_IDS = ["gemini-3.5-flash-lite"]`. The chain is two models, like the
   OpenAI and Anthropic chains.
3. A profile's override is taken for Gemini only when it is a `gemini-*` id, and the thinking knob
   is sent only to Gemini 3 and later (spec D9). This uses the prefix rule ADR-0030 and ADR-0031
   already apply. It is not the closed catalog ADR-0026 rejected.

## Alternatives rejected

- **Stay on `gemini-3.5-flash`.** It would change nothing, but it keeps an alias as the default and
  a chain that tries one backend twice.
- **`gemini-3.6-flash` as default.** It is the backend the current default really reaches, but
  Google calls it previous-generation and does not recommend it for new projects.
- **Keep `gemini-3.6-flash` as a third model.** It adds capacity diversity, but it stretches every
  first-chunk deadline (ADR-0040's invariant) and shares demand with the alias traffic. It is left
  as an open question in the spec, not chosen.

## Consequences

- The same model that was saturated for two days in late September is the default again. Since
  then the app has gained a 6 s per-model budget for live Asks (ADR-0026, 2026-10-05), so saturation
  costs about 6 s before Flash-Lite answers instead of costing the Ask.
- 3.8 Flash rejects `thinkingLevel: "minimal"`
  ([thinking](https://ai.google.dev/gemini-api/docs/generate-content/thinking)). The app sends
  `low`, `medium` or `high` only.
- Its implicit-caching minimum is 4,096 tokens
  ([caching](https://ai.google.dev/gemini-api/docs/caching)), not the ~1,024 ADR-0007 assumed. A
  shorter stable prefix does not cache (see ADR-0041).
- Tests that pin `gemini-3.5-flash` change, as ADR-0026 foresaw.

## Non-goals

- Recording which model actually served an answer (the stream-reliability spec).
- The Interactions API.

## Reopen when

- `gemini-3.8-flash` returns `503` for most Asks across a session, visible as
  `provider.fallback` with reason `overloaded` or `slow` on most `ask.started` records. Then consider
  Flash-Lite as the default.
- Google retires or reroutes `gemini-3.8-flash` or `gemini-3.5-flash-lite` (the deprecations page).

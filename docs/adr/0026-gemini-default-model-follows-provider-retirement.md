# ADR 0026 — The default Gemini model is `gemini-3.8-flash`, and the thinking knob follows the model's generation

- **Status:** accepted by the product owner (2026-09-29). **Implemented in the working
  tree, not yet committed**. Verified by unit tests and type checks. Verified live
  only as far as "the 404 is gone": as of 2026-09-28 no call to `gemini-3.8-flash`
  has completed successfully, because every attempt that day hit a provider-side
  `503` (see ADR-0027).
- **Date:** 2026-09-29 (incident 2026-09-25)
- **Amends:** D9, the shipped default-model choice that
  `packages/overlay-core/src/reasoning-selection.ts` cites for
  `DEFAULT_GEMINI_MODEL_ID`. D12, the per-profile `model:` override, is unchanged.

## Context

On 2026-09-25 every cloud reasoning call failed. That included Asks, recaps, and
the Settings → Reasoning → **Test** button. The Test button is the one path that
shows the provider's raw message, and it showed:

> `404 NOT_FOUND` — "This model models/gemini-2.5-flash is no longer available to
> new users. Please update your code to use models/gemini-3.8-flash for the latest
> features and improvements. We recommend you to use the Interactions API."

`DEFAULT_GEMINI_MODEL_ID` was `"gemini-2.5-flash"`. Nothing in the code was
wrong: the provider retired the model underneath it. Because every profile
without a `model:` override resolves to that constant, one retired id took down
the whole cloud axis at once.

Google's documentation for the successor says Gemini 3 changes one call-site
detail. On Gemini 2.5, the thinking knob is `thinkingConfig.thinkingBudget`, a
token count. On Gemini 3 it is `thinkingConfig.thinkingLevel`, one of `low`,
`medium` (the default) or `high`. Gemini 3 accepts `thinkingBudget` only for
backwards compatibility. It has no "off" setting: `minimal` is rejected. Its
thinking tokens are metered as output.

That mattered for the key test, which sent `maxOutputTokens: 8` with
`thinkingBudget: 0`. On a thinking model, a cap of 8 truncates before the model
emits any text.

## Decision

1. **`DEFAULT_GEMINI_MODEL_ID = "gemini-3.8-flash"`.** This is the successor the
   provider's own error names, not a guess. The doc comment on the constant
   records the retirement, with the date and the error text.
2. **A call site sends the thinking knob its model's generation supports.**
   `GeminiGenerateContentConfig.thinkingConfig` accepts both `thinkingBudget` and
   `thinkingLevel`, both optional. The key test (`verify-gemini-key.ts`) now sends
   `thinkingLevel: "low"` and `maxOutputTokens: 256`. The cap leaves room for the
   thinking floor. It is not a correctness bound, because the test reads nothing
   from the response. It only proves the key reaches the model.
3. **The Ask path stays unchanged.** `gemini-text-adapter.ts` sends no
   `thinkingConfig`, so it runs at the model's default, `medium`.

## Alternatives rejected

- **Keep `gemini-2.5-flash` for existing keys.** The retirement applies to "new
  users", and older keys might still work. We rejected this because the product
  cannot know which kind of key a person holds. A default that works for some
  keys and returns 404 for others is worse than one that works for all of them.
- **Move to the Interactions API**, which the error recommends. We rejected this
  for now. The whole adapter (`GeminiTextAdapter`, the `@tanstack/ai` event
  mapping, the structural SDK type) is built on `generateContentStream`, and that
  API still serves `gemini-3.8-flash`. Changing the API surface is a separate
  decision, and it has no failure forcing it yet.
- **A closed catalog of allowed Gemini ids.** This is rejected for the same
  reason `profile-editor.tsx`'s `looksLikeAnUnresolvedLocalModelTypo` already
  gives: there is no authoritative list to check against, and inventing one would
  go stale in exactly the way this incident shows.
- **Keep `thinkingBudget` everywhere, since Gemini 3 still accepts it.** Google
  documents that using it on Gemini 3 "may result in unexpected performance".
  Sending a parameter that is only tolerated on the default model is borrowed
  time.

## Consequences

- Every profile without a `model:` override now asks `gemini-3.8-flash`.
- **A profile override still wins.** A profile whose `model:` names a retired
  `gemini-2.5-*` id will keep failing with the 404. Nothing migrates overrides.
  Someone has to edit them by hand in Profiles → Model override.
- A default Ask spends more on thinking than it did on 2.5-flash with no budget
  set, because `medium` is Gemini 3's default. Lowering that is available (see
  Non-goals) but not decided here.
- Tests that pin the default use the literal `"gemini-3.8-flash"`
  (`reasoning-session.test.ts`, `settings-page.test.tsx`, the renderer's
  `fake-api.ts`). They fail loudly the next time the default moves, which is
  intended.
- Historical records that quote `gemini-2.5-flash` stay as written: for example
  the cost figure measured on it in the observability spec, and in
  `docs/progress.md`. They describe what was true when they were measured.
  `docs/progress.md`'s description of `reasoning-selection.ts` now names both
  values and the date of the change.

## Non-goals

- Tuning `thinkingLevel` for Asks. Setting `low` on the Ask path would cut
  latency and cost. It is a product trade-off (answer quality against speed
  during a live call) and needs its own measurement.
- Migrating stored per-profile overrides.
- Automatic fallback to another model when the default is retired or overloaded.
  ADR-0027 records the overload case as an open problem.
- Adopting the Interactions API.

## Reopen when

- The provider retires or renames `gemini-3.8-flash`. The symptom is a `404
NOT_FOUND` from the Test button, or a `gemini.chatStream` error record naming
  the model (ADR-0027).
- `generateContentStream` stops serving the default model, which would force the
  Interactions API question.
- `gemini-3.8-flash` turns out to be persistently overloaded (the `503`s of
  2026-09-28, ADR-0027) rather than briefly. That would make a different default
  worth choosing on availability alone.

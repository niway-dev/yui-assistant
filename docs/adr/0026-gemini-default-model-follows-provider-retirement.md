# ADR 0026 — The default Gemini model is a stable one, and the thinking knob follows the model's generation

- **Status:** accepted by the product owner (2026-09-29), then **amended the same
  day**, and amended again on 2026-09-30 with a model chain (see the first
  Amendment below). The default moved again, from `gemini-3.8-flash` to `gemini-3.5-flash`
  (see the Amendment below). The first decision was implemented in #81. The
  amendment is verified by unit tests and type checks, and live by the product
  owner: on 2026-09-29 the Settings **Test** button answered on
  `gemini-3.5-flash` with the same key that got `503`s from `gemini-3.8-flash`.
- **Superseded in part by:** ADR-0039 (2026-10-13): the default is `gemini-3.8-flash` again and
  the only fallback is `gemini-3.5-flash-lite`; the chain and default in the amendments below
  describe the history, not the code today.
- **Amended by:** ADR-0071 (2026-10-21): the effort per request kind comes from the answering
  registry, so the 2026-10-01 amendment's `medium` for Explain and "provider default" for recaps
  and digests describe the history, not the code today (see the last Amendment below).
- **Date:** 2026-09-29 (the `404` on 2026-09-25; the `503`s recorded 2026-09-28 and 2026-09-29)
- **Amends:** D9, the shipped default-model choice that
  `packages/overlay-core/src/reasoning-selection.ts` cites for
  `DEFAULT_GEMINI_MODEL_ID`. D12, the per-profile `model:` override, is unchanged.

## Amendment (2026-10-05): each model in the chain gets its own wait

**Decision.** A model that has produced nothing within its budget is given up on
and the next one is tried, without waiting for its error: 6 s for a live answer
(`low`), 20 s for an explanation or a recap/digest. The last model has no budget
of its own; the caller's deadline still applies. The chain is reordered to
`gemini-3.5-flash` → `gemini-3.5-flash-lite` → `gemini-3.6-flash`.

**Why.** On 2026-10-05, with a paid key, `gemini-3.5-flash` returned `503` after
2 s and `gemini-3.6-flash` took **17 s** to return its own `503`. Flash-Lite was
reached at 19.7 s and the Ask's 20 s first-chunk deadline, which spans the whole
chain, cut it off after 0.3 s. Every model was tried and none was given time to
answer. Flash-Lite moves up because it is the one model that answered under
saturation on 2026-10-01.

## Amendment (2026-10-01): live answers think at `low`, explanations at `medium`

**Decision.** `ProviderRequest.reasoningEffort` carries how much the model may
think. Every live Ask (`ask`, `assist-me`, `analyze-screen`) sends `low`; an
Explain sends `medium` and waits up to 60 s for its first word instead of 20.
Gemini maps it to `thinkingConfig.thinkingLevel`; Flash-Lite models get no knob.
Recaps and digests are unchanged (provider default). This settles the non-goal
"Tuning `thinkingLevel` for Asks" below, which was waiting on a measurement.

**The measurement (2026-10-01, owner's log).** At the default level,
`gemini-3.5-flash` spent 542 and 662 hidden thinking tokens on two simple
interview answers, and the first visible word took 6.5 s and 10.6 s. An Explain
on the same model sent nothing for 20 s and was cut off by the first-chunk
deadline (`explain.timeout`, `kind: first-chunk`); a thinking model is silent
until it has finished thinking. `gemini-3.5-flash-lite` reported zero thinking
tokens.

**Trade-off, chosen by the owner.** A live answer is useful only if it lands
while the question is still on the table, so it trades depth for speed. An
explanation is asked for after the answer, to go deeper, so it keeps the depth
and gets a longer wait.

**Not verified yet:** how much `low` actually cuts the first-word latency. The
owner's four React interview questions are the check.

## Amendment (2026-09-30): a model chain, because one model is not enough in a live call

**Decision.** A Gemini request tries `geminiModelChain(model)`: the requested
model, then `GEMINI_FALLBACK_MODEL_IDS` (`gemini-3.6-flash`, then
`gemini-3.5-flash-lite`), one attempt each. It moves on only when the failure is
the model's own — `404` retired, `503`/`500` overloaded, `429` rate-limited — and
only before any answer text or tool call has reached the caller. A bad key, a
rejected request or a failure after text has streamed is reported as before. This
reverses the non-goal "automatic fallback to another model" below.

**Why.** On 2026-09-30 a real interview lost every Ask twice over: first to the
retired `gemini-2.5-flash` (the app was running a stale branch), then, on current
code, to a `503` "high demand" on `gemini-3.5-flash` itself. The reopen condition
below asks for _persistent_ `503`s on the default, and one is not persistent. The
owner reopened it anyway, on the product need: during a live call an Ask that
fails has no second chance, and a default model alone cannot promise to answer.

**Why these models.** Separate models draw on separate capacity, so the next one
usually answers when one is saturated. A same-tier Flash comes first so the
answer is comparable; Flash-Lite, the fastest and lightest, is last. No Pro model:
it is too slow for a live answer.

**Consequences.**

- The same chain covers Asks, recaps and session digests, since all three go
  through `createGeminiProvider`.
- A saturated or retired model costs one extra round trip before the answer. The
  log names each hop (`provider.fallback`) and the model that answered
  (`provider.answered_by`).
- **The two fallback ids are not verified against the API.** They are taken from
  the names Google's Gemini app shows (3.6 Flash, 3.5 Flash-Lite). An id the API
  does not serve fails with `404`, which the chain treats as "move on", so a wrong
  id costs a round trip, never an answer.
- A retired model now reads "This Gemini model is no longer available. Update the
  app to use a current model." instead of "Try again in a moment", which could
  never have worked.

**Not decided here:** falling back to local reasoning when every Gemini model
fails. It needs a downloaded local model, and it is slower.

## Amendment (2026-09-29): `gemini-3.5-flash`, because a default has to answer

**Decision.** `DEFAULT_GEMINI_MODEL_ID = "gemini-3.5-flash"`. Everything else in
this ADR still holds: the thinking knob, the key test, and the Ask path running at
the model's default level.

**Why the first choice did not hold.** `gemini-3.8-flash` was picked because the
404 for the retired model named it. It is also Google's newest and most capable
Flash model, and Google's model list recommends it for new projects. Every call
to it that ADR-0027's raw error record captured, on 2026-09-28 and again on
2026-09-29, came back as:

> `503 UNAVAILABLE` — "This model is currently experiencing high demand. Spikes in
> demand are usually temporary. Please try again later."

That record only exists from 2026-09-28. An Ask on 2026-09-25, made right after
the switch, also failed about 750 ms in, but its cause was never recorded. It
matches a `503` without proving one. Two days of nothing but `503` is not a
spike. The last "Reopen when" condition below was written for exactly this case,
and it fired.

The product owner's requirement, stated directly: _a stable, usable model,
"nada high, nada max"_. The default's job is to answer during a live call. Being
the most capable model is secondary.

**Why `gemini-3.5-flash`.** Google's model list marks it **Stable** and describes
it as the "legacy baseline model": a previous-generation Flash, not the headline
one. Google's thinking documentation confirms it is a Gemini 3 model and takes
`thinkingLevel`, including `"low"`, so `verify-gemini-key.ts` needs no change.

**Alternatives considered in this amendment:**

- **`gemini-3.5-flash-lite`**: stable, and one of the two models Google names for
  new projects. It was not chosen because it trades capability for cost, and an
  Ask during a live call needs a real answer more than it needs a cheaper one. It
  is the next candidate if 3.5-flash also turns out to be unavailable.
- **`gemini-3.7-flash` / `gemini-3.6-flash`**: also stable, but closer to the
  headline model, so they are more likely to share its demand.
- **Stay on 3.8-flash and add retry/backoff**: rejected as a substitute. Retrying
  a model that has been saturated for days only delays the same error.
  Retry is still an open question in ADR-0027, as a complement to this decision.

**How it was verified.** A keychain-gated diagnostic that would have tried the
candidates directly never got its prompt shown, and was abandoned. The
verification was the Settings **Test** button instead. Its first run seemed to
fail with the same `503`, but only because the running app predated the change
and was still asking `gemini-3.8-flash`: the process had started at 15:53 and
the default changed at 17:04. After a real restart, Test answered on
`gemini-3.5-flash`. The lesson for the next model change: before you believe a
live test, check that the process's start time is later than the change.

The Test button's result is not written to the JSONL, so this verification is
the product owner's report, not a log record. The first successful Ask will be
the first logged evidence.

**Reopen when**, in addition to the conditions at the end of this ADR:

- `gemini-3.5-flash` returns `503` or `404` persistently. Try
  `gemini-3.5-flash-lite` next.
- Google retires the 3.5 generation, which its model list already calls "legacy".

The rest of this ADR is the original decision of 2026-09-29, kept as written.
Where it says `gemini-3.8-flash` is the default, read the amendment above.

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
  [`docs/progress.md`](https://github.com/csdev19/invisible-assistant/blob/f1b179aa46f89f0cd79d9130a8aebabaea537553/docs/progress.md). They describe what was true when they were measured.
  [`docs/progress.md`](https://github.com/csdev19/invisible-assistant/blob/f1b179aa46f89f0cd79d9130a8aebabaea537553/docs/progress.md)'s description of `reasoning-selection.ts` now names both
  values and the date of the change.

## Non-goals

- ~~Tuning `thinkingLevel` for Asks.~~ Decided by the 2026-10-01 amendment.
- Migrating stored per-profile overrides.
- ~~Automatic fallback to another model when the default is retired or
  overloaded.~~ Reversed by the 2026-09-30 amendment.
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

## Amendment (2026-10-16): the default and chain in this ADR are no longer current

ADR-0039 moved the default back to `gemini-3.8-flash` and shrank the chain to
`gemini-3.8-flash -> gemini-3.5-flash-lite`. The code is
`DEFAULT_GEMINI_MODEL_ID` and `GEMINI_FALLBACK_MODEL_IDS` in
`packages/overlay-core/src/reasoning-selection.ts`. The thinking-knob rule
(`thinkingLevel` for Gemini 3 models) still holds. The per-model waits and the
Explain effort are further amended by ADR-0040, which is not implemented.

## Amendment (2026-10-21): the effort per request kind comes from the answering registry (ADR-0071)

The 2026-10-01 amendment above fixed the effort per request kind in code: live Asks `low`,
Explain `medium`, recaps and digests at the provider default. ADR-0071, shipped in PR #240,
moved that table into the answering registry (`packages/domain/src/answering/`), and the
shipped values differ: live Asks still send `low`; **Explain sends `high`**; **recaps and
digests send `medium`** where they used to send nothing. A local model has no effort option,
so a local run still sends none. The 2026-10-16 amendment's "further amended by ADR-0040, which
is not implemented" is outdated for the effort half: ADR-0040's effort decision is what ADR-0071
implements. Its timing table (the per-model waits) is still not implemented: `firstChunkBudgetMs`
in `main/ai/chat-provider.ts` only treats `low` specially, so an Explain at `high` gets the same
20 s per model before the chain moves on as it did at `medium`. Whether `high` makes Gemini miss
that budget and fall back to the lite model has not been measured.

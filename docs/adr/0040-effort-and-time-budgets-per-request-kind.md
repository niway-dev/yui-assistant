# ADR 0040 — Effort and time budgets are set per request kind, and inner budgets always fit inside outer deadlines

- **Status:** proposed; **not implemented** as of 2026-10-16. Recorded by the spec
  `docs/specs/2026-10-13-thinking-models-and-timing.md` (D3, D4, D5). The code then had
  Explain at `reasoningEffort: "medium"` in `apps/desktop/src/main/ai/ask-session.ts`, the
  old constants in `apps/desktop/src/main/ai/ask-deadlines.ts`, and no per-kind table (spec PR 4).
  The numbers are starting values. The spec's live measurement sets the final ones. **Amended by
  [ADR-0071](0071-effort-is-a-model-option-chosen-per-request-kind.md) (implemented on
  `feat/answering-registry`, 2026-10-21; not verified in the running app):** decision 1 (the effort
  values, Explain at `high`) is implemented by that branch: effort is a model option read from the
  answering registry, and two of the values are shown, disabled, in Settings and onboarding. The
  timing table and the deadline invariant are still not implemented.
- **Date:** 2026-10-13
- **Amends:** ADR-0026's 2026-10-01 amendment (Explain at `medium`, recaps and digests at the
  provider default) and 2026-10-05 amendment (6 s live / 20 s otherwise per model); ADR-0030 decision 4
  and ADR-0031 decision 4 (effort values `low` / `medium`).

## Context

Two timers guard every cloud request. Inside a provider, `coalesceModels` gives each model but the
last a first-chunk budget, then tries the next model. Around the whole request, `withDeadlines`
applies an outer first-chunk deadline and an overall deadline. The budget is chosen by effort
(`low` 6 s, else 20 s); the outer deadline is chosen per call site. Nothing relates the two:

- **Explain.** ADR-0026 raised Explain's outer deadline to 60 s because a thinking model is silent
  until it has finished thinking. The inner budget stayed at 20 s, so the thinking model is still
  abandoned at 20 s and Flash-Lite usually answers.
- **Recap.** The outer and inner timers are both 20 s, and the outer is armed first, so the fallback
  model never runs.
- **Digest.** It calls the provider with no signal and no deadline, so a stalled stream hangs it.

Explain's `medium` effort is the default on Gemini and OpenAI, so it adds no depth there. On Claude
Sonnet 5.5, whose default is `high`, it is _less_ depth than the default. Recaps and digests send no
effort, so they run at each provider's own default.

Thinking events never count as a first chunk: the app shows no reasoning, and Gemini sends none.

## Decision

1. **Effort per request kind.** Live Ask `low`, Explain `high`, recap `medium`, digest `medium`,
   key test `low`. `ProviderRequest.reasoningEffort` accepts `low | medium | high`. Gemini 3 maps it to
   `thinkingLevel` (Flash-Lite at `low` gets no knob; Gemini 2.x gets none), OpenAI to
   `reasoning.effort`, Anthropic to `output_config.effort`. Local llama ignores it. Every value is
   documented as accepted by every chain model (spec §2.1).
2. **One timing table, keyed by request kind** (spec §5.3):

   | Kind        | B (per non-last model) | Last-model floor | F (outer first visible) | O (overall) |
   | ----------- | ---------------------- | ---------------- | ----------------------- | ----------- |
   | Live Ask    | 6 s                    | 8 s              | 20 s                    | 120 s       |
   | Explain     | 45 s                   | 45 s             | 100 s                   | 180 s       |
   | Recap chunk | 20 s                   | 20 s             | 45 s                    | 120 s       |
   | Digest      | 30 s                   | 30 s             | 90 s                    | 300 s       |
   | Key test    | —                      | —                | 15 s per model          | 15 s        |

3. **The invariant** `(maxChain − 1) × B + lastModelFloor ≤ F < O`, with `B < F`, is asserted by a
   unit test over every row and every provider's real chain length. A change to a chain or a number
   that breaks it fails the build.
4. **The digest runs under the Digest row.** Its `AbortSignal` and the deadline mechanism come from
   the stream-reliability spec (its D10). This ADR sets the values. If that spec leaves the
   mechanism open, `withDeadlines` moves into
   `@invisible-assistant/overlay-core`, which is pure and already has no Electron dependency.
5. **Silence means no visible output.** A thinking phase does not extend a model's budget. Each
   attempt logs when the provider accepted the request (`provider.attempt.acceptedMs`), so a later
   decision can add a separate, shorter "accepted" budget if the logs show that saturated models,
   not thinking models, are what consumes the budget.

## Alternatives rejected

- **Keep effort-keyed budgets.** Explain would still need its own row, and recap and digest share an
  effort while their deadlines differ. The kind is what the caller knows.
- **A runtime clamp instead of a test.** Clamping each model's budget to the time left would never
  fail visibly, and a misconfigured row would quietly starve the last model. Chains are
  constants, so a static check is exact.
- **Let a provider's "still thinking" signal extend the budget.** Anthropic and OpenAI send one and
  Gemini does not, so behaviour would differ by provider. The person sees silence either way.
- **Leave recap and digest at the provider default.** The defaults differ (`high` on Sonnet 5.5,
  `medium` elsewhere), so the same feature would cost and behave differently per provider for no
  reason anyone chose.

## Consequences

- An Explain can be silent for up to 45 s on the first model and up to 100 s in total before it
  fails. Its answers come from the deeper model more often, at a higher thinking cost.
- A recap whose first model is silent now reaches its fallback.
- A stalled digest fails and is retried under D24's attempt cap instead of hanging until restart.
- On Anthropic, each route keeps one constant effort, as Anthropic advises for caching. Explain
  never shared the Ask's Anthropic cache anyway, because its tool set differs (ADR-0041).
- The budgets free a request only if aborting it reaches the HTTP request. The Gemini adapter does
  not pass `abortSignal` today. That fix belongs to the stream-reliability spec.

## Non-goals

- Showing thinking progress in the UI.
- Anthropic's per-message effort beta.
- Cross-provider fallback (ADR-0038).

## Reopen when

- The live measurement (spec §7) shows the p90 first-visible time of a default model at its kind's
  effort exceeding that kind's B, or more than a quarter of fallbacks with `acceptedMs` above 4 s.
- A chain grows past two models.
- The owner finds Explain's wait too long, or recap and digest quality too low at `medium`.

**Reopen conditions of the amended ADRs.** ADR-0026's 2026-10-01 amendment named its own unverified
point ("how much `low` actually cuts the first-word latency"), and that is still unmeasured. ADR-0031's
conditions (no cache, or the 6 s budget sending most answers to Haiku) are unmet. This amendment rests
on the owner's decision for Explain and on code and documentation evidence, not on those conditions.

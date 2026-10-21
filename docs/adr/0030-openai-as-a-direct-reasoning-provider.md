# ADR 0030 — OpenAI is a second cloud reasoning provider, called directly

- **Status:** accepted by the product owner (2026-10-05). Implemented on branch
  `feat/openai-provider`; not yet exercised against the live OpenAI API. **Suspended since
  2026-10-21 by [ADR-0068](0068-answers-run-locally-until-the-hosted-cloud-model-ships.md):** the
  `openai` mode cannot be chosen until the hosted cloud model ships; the adapter stays.
  **Suspension lifted by
  [ADR-0069](0069-answering-tiers-vendors-and-models-as-one-typed-tree.md) (implemented on
  `feat/answering-registry`, 2026-10-21; not verified in the running app):** OpenAI is a selectable
  vendor under the BYOK tier on that branch.
- **Date:** 2026-10-05
- **Amended by:** the 2026-10-16 amendment below (default model).
- **Amends:** D14's reasoning axis (`gemini | local-llama` becomes
  `gemini | openai | local-llama`).

## Context

Gemini was the only cloud provider. Between 2026-09-28 and 2026-10-05 it returned
`503 UNAVAILABLE` ("high demand") on every Flash model this app uses, on a paid
key, often enough that live interviews lost answers. ADR-0026's amendments made
the app walk a chain of Gemini models, but every model in that chain shares one
provider's capacity.

The owner also prefers OpenAI's conversational style for an assistant that
explains things aloud: "Claude es horrible para explicar... para hablar prefiero
openai".

## Decision

1. **`openai` is a reasoning mode**, beside `gemini` and `local-llama`, with its
   own key stored encrypted in `credentials.json` like the Gemini one, a Test
   button in Settings, and an OpenAI option on Home's Cloud side.
2. **Default model `gpt-6-sol`**, fallback `gpt-6-luna`, using the same model
   chain and per-model first-chunk budget as Gemini (`chat-provider.ts`,
   extracted from `gemini-provider.ts` so both providers share it). Prices at the
   2026-09-22 launch: Sol $2 / $10, Luna $0.10 / $0.50 per million input /
   output tokens.
3. **Called directly, through `@tanstack/ai-openai`**, TanStack AI's official
   adapter (OpenAI Responses API). This required moving `@tanstack/ai` from
   0.53.0 to 0.64.1; the hand-written Gemini adapter needed no change.
4. **Reasoning effort maps to OpenAI's `reasoning.effort`**: `low` for live
   answers, `medium` for Explain, as with Gemini's `thinkingLevel` (ADR-0026).
5. A profile's `model:` override is used for OpenAI only when it is a `gpt-*` id.
6. OpenAI's raw error is logged and a friendly sentence shown (ADR-0027); the log
   redaction now also strips `sk-…` keys, because OpenAI can echo part of a
   rejected key.

## Alternatives rejected

- **OpenRouter as the one cloud integration.** Its strength, routing a request to
  whichever provider or model is available, works against this app: the app
  records which model produced each answer (Explain replays it), and a router
  silently substituting another model or provider makes that record untrue.
  Every intermediary layer can also alter provider-specific behaviour (reasoning
  blocks, prompt caching keys — ADR-0007), which the coding-agent community has
  hit in practice, and meeting transcripts would pass through one more third
  party. The model chain this app needs is already ours (ADR-0026).
- **Claude.** Excellent for code, but the owner finds its explanations less
  readable for a spoken assistant. Not excluded technically; not chosen.
- **A hand-written OpenAI adapter, as for Gemini.** TanStack AI ships an official
  one; maintaining our own would be cost without a reason.

## Consequences

- Two independent cloud providers. **Not yet a cross-provider fallback**: when the
  OpenAI chain fails, the Ask fails; it does not fall back to Gemini. That is the
  next step, and it needs a decision about which provider leads.
- `@tanstack/ai` 0.64 is a dependency bump the Gemini path also runs on.
- A recap or digest resolves its mode the same way an Ask does, so `openai` works
  for them too.

## Non-goals

- Cross-provider fallback.
- Any other provider.
- Changing which mode is the default (`local-llama`, ADR-0018).

## Reopen when

- OpenAI proves as unavailable as Gemini was, which would make cross-provider
  fallback urgent rather than next.
- The owner's preference for OpenAI's style changes, or another provider's
  conversational quality clearly overtakes it.
- TanStack AI's OpenAI adapter falls behind OpenAI's API in a way this app needs.

## Amendment (2026-10-16): the default model is `gpt-6.1-sol`

Decision 2 above names `gpt-6-sol`. Since 2026-10-13 (commit `88667bf`, recorded
in [`docs/progress.md`](https://github.com/csdev19/invisible-assistant/blob/f1b179aa46f89f0cd79d9130a8aebabaea537553/docs/progress.md#thinking-models-pr-1-gemini-chain-override-rule-effort-high-2026-10-13) as an owner answer) the code default is `gpt-6.1-sol`,
with `gpt-6-luna` still the fallback: `DEFAULT_OPENAI_MODEL_ID` and
`OPENAI_FALLBACK_MODEL_IDS` in `packages/overlay-core/src/reasoning-selection.ts`.
The rest of the decision is unchanged. A live Test of `gpt-6.1-sol` has not been
run.

## Amendment (2026-10-21): suspended until the hosted cloud model ships

[ADR-0068](0068-answers-run-locally-until-the-hosted-cloud-model-ships.md) closes every cloud
reasoning mode, `openai` included, until the hosted cloud model ships. Settings lists "OpenAI
(cloud) — Coming soon" disabled, the OpenAI key row has no key field and no Test, a stored `openai`
mode is read back as `local-llama`, and main refuses the mode at `settings:update`, `session:start`
and provider resolution. The adapter, its default model and its tests are unchanged and unreached.
The decision above returns when ADR-0068 is reopened.

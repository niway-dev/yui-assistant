# ADR 0038 — The reasoning provider the owner chooses is the only one called

- **Status:** accepted; describes behavior already in the code (2026-10-13). Owner decision, recorded by the spec
  `docs/specs/2026-10-13-thinking-models-and-timing.md` (D1). No code changes: the code already
  behaves this way. This ADR closes a door that two earlier ADRs left open.
- **Date:** 2026-10-13
- **Amends:** ADR-0030 "Consequences" ("Not yet a cross-provider fallback… That is the next step")
  and its non-goal; ADR-0031 "Consequences" and non-goal of the same wording; ADR-0026's 2026-09-30
  amendment, "Not decided here: falling back to local reasoning".

## Context

ADR-0026 gave each provider a chain of its own models, so a saturated model gives way to a sibling.
ADR-0030 added OpenAI and called cross-provider fallback "the next step, and it needs a decision about
which provider leads". ADR-0031 added Anthropic with the same wording. ADR-0026 left falling back to
local reasoning undecided. The open question invited a change that would send a Claude Ask to Gemini
when Anthropic fails.

The owner decided against it: the provider chosen is always used. Every reopen condition for
cross-provider fallback in ADR-0030 and ADR-0031 ("proves as unavailable as Gemini was") is unmet.
This ADR does not reopen those decisions. It removes the forward-looking "next step" they recorded.

## Decision

1. A request runs only on the reasoning mode resolved for it (`gemini`, `openai`, `anthropic` or
   `local-llama`). When every model in that provider's chain fails, the request fails with that
   provider's message.
2. Fallback stays inside one provider, between the models of its chain (ADR-0026, ADR-0030,
   ADR-0031). No cloud provider falls back to local reasoning, and local reasoning falls back to no
   cloud provider.

## Alternatives rejected

- **Cross-provider fallback in a fixed order.** It would answer more Asks during an outage, but the
  answer would come from a model the owner did not choose. The owner chose providers partly for
  their style (ADR-0030, ADR-0031). Explain replays the answer's model, and a silent switch would
  also send meeting text to a second company.
- **Cross-provider fallback behind a setting.** It would keep the option without making it a
  default, but it would add a mode to test and explain, with no request for it.
- **Fall back to local reasoning.** It needs a downloaded model and is slower. The cost of a
  failed Ask in a live call is real, but a slow local answer seconds later is not what the owner
  asked for.

## Consequences

- An outage of the chosen provider fails Asks, Explains, recaps and digests. The person switches
  provider on Home or in Settings.
- The model chains and their time budgets (ADR-0040) carry all of the resilience. That is why the
  key test now checks every model in the chain (spec D11).
- The record of which provider answered stays trivially true.

## Non-goals

- Changing any provider's model chain (ADR-0039 does that for Gemini).
- Choosing the default reasoning mode (ADR-0018).

## Reopen when

- The owner asks for answers to survive a provider outage, for example after losing a live call to
  one.
- A provider's chain fails as a whole often enough that the logs show repeated
  `provider.fallback` followed by a failure on the last model, across more than one session.

# ADR 0071 — Effort is a model option, chosen per request kind, and shown as a setting

- **Status:** accepted; implemented on `feat/answering-registry` (2026-10-21); not verified in the running app. Proposed the same day (owner decision; recorded by
  `docs/specs/2026-10-21-answering-tiers-vendors-models-design.md`, backlog
  csdev19/invisible-assistant#235). Effort now comes from the registry (Explain at `high`); the two
  effort selects in Settings and onboarding are drawn disabled with "Coming soon", so nothing is
  editable yet. Amended 2026-10-24: Settings no longer draws them (see Amendment).
- **Date:** 2026-10-21
- **Amends:** [ADR-0040](0040-effort-and-time-budgets-per-request-kind.md) decision 1 — the
  **values** per request kind stand (live Ask `low`, Explain `high`, recap and digest `medium`, key
  test `low`); what changes is **where the value comes from** and that two of them are visible and,
  later, editable. ADR-0040's timing table and invariant are untouched.
- **Relates to:** [ADR-0069](0069-answering-tiers-vendors-and-models-as-one-typed-tree.md),
  [ADR-0026](0026-gemini-default-model-follows-provider-retirement.md), [ADR-0030](0030-openai-as-a-direct-reasoning-provider.md),
  [ADR-0031](0031-anthropic-as-a-third-reasoning-provider.md).

## Context

`ProviderRequest.reasoningEffort` is a shared `low | medium | high` parameter that each call site
hard-codes (`ask-session.ts`: Ask `low`, Explain `medium` today; ADR-0040 raises Explain to `high`).
The parameter means a different thing per vendor — Gemini 3's `thinkingLevel`, OpenAI's
`reasoning.effort` (`none` … `max`), Anthropic's `output_config.effort` (default `high`) — and
nothing per vendor: local llama ignores it, Flash-Lite at `low` has no knob (ADR-0040 §2.1). Nothing
in the app shows a person which effort their answers get, and the owner wants that explicit now and
adjustable later.

T3 Code declares effort as an **option descriptor on the model** (`ModelCapabilities.optionDescriptors`,
a select with choices), and a selection is `{ instanceId, model, options }`. The choices come from
the model, so a model without the knob has no option.

## Decision

1. **Effort is a model option.** Each model record in the answering registry (ADR-0069) declares its
   option descriptors; `effort` is one, with the choices that model accepts (`low`, `medium`, `high`
   where ADR-0040 §2.1 documented them; none for local llama and Flash-Lite). The domain carries the
   abstract levels; each vendor adapter maps them as ADR-0040 decision 1 says.
2. **The value is chosen per request kind**, as ADR-0040 decided: `shortAnswer` (live Ask) `low`,
   `explanation` (Explain) `high`, recap and digest `medium`, key test `low`. Recap, digest and key
   test stay product-defined and invisible.
3. **Two of them are shown in Settings › Answers and in the onboarding Answers step**, under the
   tier cards, with the copy "Short answers run at **low** effort; explanations go up to **high**. You
   can change this later." and two selects, **Short answers** and **Explanations**. Each select lists
   the chosen model's `effort` choices; today each lists exactly one, disabled, with "Coming soon" —
   the owner wants the control explicit before it is adjustable. A model with no `effort` option shows
   "Not adjustable for this model".
4. **A person's override, when allowed, is stored in `AnswerPreferences.options`** per request kind
   (ADR-0069 decision 6) and travels with the session like the rest of the preferences.

## Alternatives rejected

- **A global effort setting.** One value cannot serve a 6-second live answer and a deliberate
  explanation; ADR-0040 already keyed it by kind.
- **A per-vendor enum of raw values** (`thinkingLevel`, `none…max`). Leaks vendor vocabulary into the
  domain and the UI; the abstract levels plus a per-vendor mapping already exist.
- **Keep effort invisible until it is adjustable.** The owner wants people to see what runs; a
  one-choice select is cheap and makes the later change a data change.

## Consequences

- `ProviderRequest.reasoningEffort` is fed from the tree instead of a literal at each call site;
  `ask-session.ts` loses its hard-coded values. Explain moves to `high`, implementing ADR-0040
  decision 1.
- Two i18n strings and two selects on two surfaces; the flow pages for onboarding and Settings say so.
- The registry doc (ADR-0072) lists each model's effort choices.

## Non-goals

- Letting the person change effort in this work; the selects have one choice.
- Showing or changing recap, digest or key-test effort.
- Any timing change (ADR-0040 decisions 2–5).

## Reopen when

- A model's accepted levels change (a vendor adds or removes one): the descriptor changes, with an
  amendment to ADR-0069.
- Real usage shows people want a different default for short answers or explanations.

## Amendment (2026-10-24): Settings › Answers no longer draws the effort selects

Decision text says two disabled selects on two surfaces. The Settings v2 design (Claude Design,
"App 5 Settings v2") drops them from Settings › Answers: two disabled controls with "Coming soon"
took a third of the section and let nothing be changed. Settings now draws no effort control; the
onboarding Answers step keeps its two disabled selects as the signpost, and `effort-fields.tsx`
stays. The values, where they come from and ADR-0040's timing are untouched. When effort becomes
editable, Settings draws the selects again, enabled, from the same component.

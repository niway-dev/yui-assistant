# ADR 0053 — Launch pricing: one Cloud plan with a question allowance

- **Status:** proposed; not implemented. The 500-question allowance is provisional until calibrated
  (spec). The desktop and `packages/domain` still show earlier prices (USD 10/month; USD 8 and 24).
  **Superseded in part by [ADR-0070](0070-cloud-usage-is-metered-in-credits.md) (proposed,
  2026-10-21):** the unit of Cloud allowance becomes the credit, weighted per model.
  **Partially superseded in product direction by [ADR-0075](0075-software-license-and-five-useful-session-trial.md) (2026-10-21):** Local/BYOK require a software license after a five-useful-session trial; their free fallback is no longer unconditional. Enforcement and new License prices are not implemented.
- **Date:** 2026-10-18
- **Supersedes in part:** [ADR-0046](0046-website-accounts-on-better-auth-and-neon.md) — its plan
  prices (License USD 8/month, Cloud USD 24/month), the 14-day trial and its start rule.
- **Relates to:** [ADR-0052](0052-polar-billing-behind-a-port.md) (how it is charged),
  [ADR-0051](0051-desktop-account-via-browser-sign-in.md) (trial-end dialog; its "open conflict:
  plan constants" is resolved here), [ADR-0032](0032-interrupted-answers-are-kept.md),
  [ADR-0041](0041-usage-is-billed-totals-summed-per-run.md),
  [ADR-0025](0025-one-transcription-engine.md), `docs/specs/2026-10-18-yui-pricing-design.md`.

## Context

Several prices were on record at once: USD 8/24 in ADR-0046 and the domain constants, USD 6/12 in a
conversation, USD 10/month plus a USD 39 Pro licence in the business pages and the Onboarding v2
copy. None was validated. Estimated cost per question is USD 0.003–0.022 on a cheap multimodal model;
Polar keeps 6.5% + USD 0.50 per payment on a non-US card. Competitors with live assistance charge
about USD 14–20/month.

## Decision

1. **One paid plan, Cloud:** USD 15/month or USD 144/year, with **500 questions a month**,
   provisional until calibrated from two weeks of real answers (cost per question p50 and p95).
2. **Local and BYOC are free.** Pro (USD 39 one-time) is deferred until Pro features exist.
3. **Trial:** 30 Cloud questions, no card, one per account, counted from the first real session,
   enforced by the gateway.
4. **A question counts** once its first token reached the user, even if interrupted afterwards.
   Provider errors and cancels before the first token never count.
5. **Exhaustion** falls back to Local or BYOC. A live session is never cut; the limit applies when
   it ends.
6. **No cloud transcription** in the MVP; transcription stays local.

## Alternatives rejected

- **USD 6 / 300 and USD 12 / 1,000 questions:** a heavy user costs more than the plan nets, and the
  fixed fee takes 15% of USD 6.
- **USD 10/month:** USD 8.85 net leaves almost no room for a heavy user.
- **Two Cloud plans at launch (USD 15 and USD 29):** two quotas to guess without data; added when a
  real user exhausts the first.
- **Unlimited questions:** cost is unbounded until real usage is known.
- **A time-based allowance (hours):** cost follows questions and images, not minutes.

## Consequences

- The domain plan constants, the Onboarding v2 copy ("$10/mo") and the business pages must change
  when billing is implemented.
- The gateway needs a reserve/confirm/release ledger and a "first real session" signal from the app.
- Overrun inside a live session is possible and must be monitored.

## Non-goals

- Calibrating the allowance (follows real usage).
- Pro features, team plans and regional pricing.

## What would reopen this

- Calibration shows p95 cost per question above USD 0.022, or the allowance rule fails.
- Fewer than a handful of activated trial users try to buy at USD 15, or most buyers exhaust 500.
- The Cloud model or its price changes enough to move the cost per question.

## Amendment (2026-10-18)

- **Published prices:** the public Home (`apps/web-hono`, `#pricing`) now shows Local and BYOC free
  and Cloud at USD 15/month or USD 144/year with 500 questions and a 30-question trial, with a note
  that Cloud is not on sale yet and the allowance may change. Nothing is charged; the decision stays
  proposed until billing is built.

## Amendment (2026-10-21): software access is licensed

The owner replaced the permanently free Local/BYOK direction with a software license covering both
modes and five useful trial sessions without duration limits (ADR-0075). Local-only promotional
extensions are possible; ordinary BYOK trial extensions are not. This replaces decision 2 and the
unconditional Local/BYOK fallback in decision 5; Cloud credit accounting remains proposed under
ADR-0070. A new License price and Cloud bundle have not been approved. This is a product-direction
change, not implementation or a published agreement; existing code and copy still need migration.

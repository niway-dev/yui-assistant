# ADR 0052 — Polar sells the subscription; the gateway owns the question balance

- **Status:** proposed; not implemented. No product, checkout or webhook exists in Polar, and no
  gateway exists on `main`. Charging is blocked on Polar's written eligibility answer (spec).
- **Date:** 2026-10-18
- **Supersedes in part:** [ADR-0046](0046-website-accounts-on-better-auth-and-neon.md) — its plan
  for Paddle as the merchant of record and its "Paddle's subscription state should become the source
  of truth for `status`" reopen clause.
- **Relates to:** [ADR-0053](0053-launch-pricing-and-question-allowance.md) (what is sold),
  [ADR-0051](0051-desktop-account-via-browser-sign-in.md) (`yui://billing/refresh`),
  `docs/specs/2026-10-18-yui-pricing-design.md`, csdev19/invisible-assistant#183.

## Context

Yui needs to charge for Cloud. The founder sells from Peru, where Stripe does not onboard
merchants, and already has a Polar organization (Niway). ADR-0046 named Paddle as the planned
merchant of record before Polar was considered; the business notebook's candidates were Lemon
Squeezy, Paddle and PayPal. Autumn, a billing layer that tracks credits, runs on the seller's own
Stripe account and so needs a US company.

Yui's cost grows with questions, not with time, and a question can involve several model calls.
Something must decide, before each model call, whether the account may ask. That check cannot
round-trip to a payment provider on every question.

## Decision

1. **Polar is the merchant of record** for Yui. It sells the Cloud subscription through its hosted
   checkout and manages it through its customer portal.
2. **A `BillingProvider` port** in the application layer: create a checkout, open the customer
   portal, verify and parse a webhook, read subscription state. `infra-billing-polar` is its only
   adapter.
3. **The Yui Gateway owns the question balance** and its ledger, in Neon. It reserves a question
   before calling the model, confirms it on the first streamed token, and releases it on error or
   on a cancel before the first token. Reservations expire.
4. **Webhooks are the source of truth** for entitlements. They are signature-verified, idempotent
   by event id, and ordered by the subscription's timestamps. `subscription.canceled` keeps access
   until the period ends; `subscription.revoked` ends it.
5. **The checkout success redirect only triggers a refresh** (`yui://billing/refresh`); it never
   grants anything.
6. **Polar products are fixed recurring prices** with metadata `product`, `plan`, `interval` and
   `questions`. No metered, seat or per-unit pricing, and no Polar trial.

## Alternatives rejected

- **Paddle** (ADR-0046's plan): credible, but the founder already has a working Polar organization
  and payout route; switching adds a second onboarding for no known gain.
- **Autumn on Stripe:** needs the seller's own Stripe account, so a US company first.
- **Polar usage-based billing for questions:** moves the balance check to Polar's meters, adds a
  network dependency to every question and makes the bill vary; the plan sells a fixed allowance.
- **Polar's free trial for the 30 questions:** it requires a card, which the trial must not.
- **Granting Cloud on the success redirect:** the redirect can be lost, replayed or forged.

## Consequences

- Changing provider means a new adapter; the balance and ledger stay in Yui's database.
- Yui must build and operate the gateway, the ledger and webhook handling; Polar's metering is not
  used.
- Kaipu shares the Niway organization unless the spec's separate-organization option is chosen, so
  a Polar decision about Yui can affect Kaipu.
- The account plan constants in `packages/domain` (ADR-0046) become a projection of webhook state
  when billing is built.

## Non-goals

- Implementing the gateway, ledger, adapter or webhook endpoint.
- Creating Polar products before the eligibility answer.
- Seats, team plans, credit packs, and the Pro licence.
- The seller's Peruvian tax and invoicing obligations.

## What would reopen this

- Polar rejects or restricts Yui, or its fees or payout route to Peru change materially.
- The founder incorporates in a country Stripe supports, making Autumn or Stripe Billing viable.
- The gateway cannot keep the balance consistent without a provider's metering.

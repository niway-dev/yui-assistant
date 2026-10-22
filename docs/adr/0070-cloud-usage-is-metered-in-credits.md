# ADR 0070 — Cloud usage is metered in credits, with a refilling base bucket and a monthly overage

- **Status:** proposed (2026-10-21, owner decision; recorded by
  `docs/specs/2026-10-21-answering-tiers-vendors-models-design.md`, backlog
  csdev19/invisible-assistant#235). **Not implemented**; nothing is charged and no gateway exists.
  Amounts are provisional until the calibration ADR-0053 already planned. As of
  `feat/answering-registry` (2026-10-21) the registry's model record has the optional
  `creditWeight` field this ADR names, and no model sets it.
  **Amended by [ADR-0075](0075-software-license-and-five-useful-session-trial.md) (2026-10-21):** Local/BYOK are licensed after their software trial, so fallback requires a valid entitlement. Cloud credit accounting remains proposed and separate.
- **Date:** 2026-10-21
- **Supersedes in part:** [ADR-0053](0053-launch-pricing-and-question-allowance.md) — its unit of
  allowance (500 **questions** a month) and the 30-**question** trial. Its plan price, "Local and
  BYOC are free", when a unit counts (first token reached the person), exhaustion falling back to
  Local or BYOK without cutting a live session, and no cloud transcription all stand.
- **Relates to:** [ADR-0069](0069-answering-tiers-vendors-and-models-as-one-typed-tree.md)
  (the model record carries the weight), [ADR-0052](0052-polar-billing-behind-a-port.md) (Polar
  only needs to know a subscription is active; the balance is Yui's), [ADR-0041](0041-usage-is-billed-totals-summed-per-run.md).

## Context

ADR-0053 counts **questions** because every Cloud answer was assumed to run on one cheap model, so
every question cost about the same. The owner now wants Cloud to let a person pick a heavier model
— Opus, Fable, Astra — and pay for it: a question on a model that costs ten times more cannot count
as one. Hosted chat products with that choice meter a currency and weight it per model: T3 Chat
uses a base allowance that refills every few hours plus a monthly overage, and marks its "$$$+"
models as draining the allowance fastest (third-party description, 2026-10; shape used here, numbers
not).

## Decision

1. **The unit is the credit.** Every Cloud model declares an integer `creditWeight` in the answering
   registry (ADR-0069); the cheapest model is 1. A question consumes its model's weight.
2. **A question still counts when its first token reached the person** (ADR-0053 decision 4).
   Vendor errors and cancels before the first token consume nothing.
3. **Two buckets.** A **base** bucket refills every N hours; an **overage** bucket refills monthly
   and is drawn from when the base is empty. The trial is a base bucket with no overage. N, both
   sizes and every weight are provisional and set by the calibration ADR-0053 planned (two weeks of
   real answers, cost per question p50 and p95), now per model.
4. **Exhaustion** behaves as ADR-0053 decision 5: the app falls back to Local or BYOK, a live session
   is never cut, the limit applies when it ends.
5. **The balance lives in Yui's gateway**, not in Polar (ADR-0052 unchanged). The desktop shows the
   two buckets as usage windows with a refill time, the shape T3 Code's `ServerProviderUsageWindow`
   uses (`kind`, `usedPercent`, `resetsAt`, `windowDurationMins`).

## Alternatives rejected

- **Keep questions and forbid heavier models in Cloud.** Closes the door the owner wants open.
- **Questions with a per-model multiplier.** That is a credit under another name, with a confusing
  unit ("this question counted as 4 questions").
- **Dollar-denominated balance.** Exposes vendor prices and currency to the person; a credit is
  stable when a vendor changes its price.
- **One monthly bucket only.** A refilling base bucket lets a heavy day happen without exhausting the
  month, which is what the reference products do and what a live call needs.

## Consequences

- The pricing copy ("500 questions", "30-question trial") on the public Home and in the business
  pages must change to credits when billing is built; until then it stays marked "not on sale yet".
- The gateway's ledger reserves and confirms **weights**, not units of one.
- `packages/domain` plan constants gain the credit shape; amounts stay empty until calibrated.
- The model record in the answering registry carries `creditWeight` for Cloud models and nothing for
  Local and BYOK, which are free.

## Non-goals

- Fixing any number: bucket sizes, N hours, weights, the trial size.
- Selling credits separately from the plan, team plans, regional pricing.
- Building the gateway or the ledger.

## Reopen when

- Calibration shows that weights cannot be kept as small integers (cost spread too wide), or that a
  single bucket is enough in practice.
- Polar or a tax rule requires a unit other than a credit.

## Amendment (2026-10-21): fallback requires software access

ADR-0075 replaces this record's preserved free Local/BYOK assumption and unconditional fallback.
The future Cloud gateway must not treat Local/BYOK as automatically available when Cloud credits
run out; evaluate software access, confidentiality and model readiness. The five-useful-session
software trial is not a Cloud-credit allowance. This does not implement or set Cloud weights,
bucket sizes, pricing or billing.

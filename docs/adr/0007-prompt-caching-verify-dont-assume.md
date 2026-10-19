# ADR 0007 — Verify prompt caching explicitly; do not assume it in the cost model (open decision O6)

- **Status:** accepted; verification procedure implemented 2026-09-04, **never
  run as of 2026-10-16**, and only ever designed for Gemini (OpenAI and Anthropic
  unchecked; see the amendment) — this environment has no `GEMINI_API_KEY` (Phase 8's own central
  constraint). `apps/desktop/src/main/ai/prompt-caching-verification.test.ts`
  is the exact call sequence below, real and runnable, gated on that env var
  (`describe.skipIf`) so it is skipped — not attempted — in every run this
  environment produces. A human with a real key runs it with one command:
  `GEMINI_API_KEY=... bun run test:prompt-caching` (from `apps/desktop`). See
  [`docs/progress.md`](https://github.com/csdev19/invisible-assistant/blob/f1b179aa46f89f0cd79d9130a8aebabaea537553/docs/progress.md#phase-8--reasoning-end-to-end)'s Phase 8 entry for the full account.
- **Date:** 2026-09-03
- **Applies to:** the payload assembler and provider adapters (Phase 8)
- **Blocks:** Phase 8

## Context

The payload contract (`09-reimplementation-reference.md` §5) orders every
request as a stable prefix (instructions → notes → checklist) followed by a
volatile suffix (transcript → image → question), explicitly so the stable
prefix is eligible for provider-side prompt caching. `07-backlog.md` records
that this was **never confirmed working end to end** in the old app: a real
session logged `cachedContentTokenCount: 0 of 197`, but that call was below
Gemini's roughly 1,024-token implicit-caching minimum, so it proves nothing
either way. `03-decisions.md` D20 (6–9 s latency, accepted) and the cost
estimates in the old repo's evaluation work assume caching is active; neither
assumption has ever been checked against a session with a large enough stable
block to cross the minimum.

This is not a product/scope decision like O5/O2/O7 — it is an empirical
question about a specific provider's runtime behaviour that cannot be answered
by reasoning from the decision log. It can only be answered by making a real
call with a stable prefix over the caching threshold and reading
`cachedContentTokenCount` back, which requires Phase 8's payload assembler and
a live provider adapter to exist first.

## Decision

**The cost and latency model does not assume caching until it is measured.**
Phase 8 adds an explicit verification step, before any cost/latency claim is
written down for the shipped provider:

1. Assemble a real payload whose stable prefix exceeds the provider's
   documented implicit-caching minimum (~1,024 tokens for Gemini — confirm the
   current figure against the provider's own documentation at implementation
   time, per ADR-0002's permitted-inputs rule).
2. Make two calls with the same stable prefix and different volatile suffixes,
   and read `cachedContentTokenCount` (or the equivalent field) on the second.
3. Record the result — cached or not — in [`docs/progress.md`](https://github.com/csdev19/invisible-assistant/blob/f1b179aa46f89f0cd79d9130a8aebabaea537553/docs/progress.md#adr-0007--the-verification-procedure-real-and-runnable-not-run) and in this ADR's
   status, with the numbers, as Phase 8's exit-criteria evidence for this
   specific claim.

**If caching is confirmed working:** the D20 latency/cost budget carries
forward as a verified number, not an inherited assumption; note it here.

**If it stays at zero:** per the backlog's own next step, move the stable
block into the first `user` message of `contents` instead of
`systemInstruction`, re-run the same test, and record whichever placement
actually caches. If neither caches with the shipped provider, the cost model
in any user-facing pricing or budget documentation states plainly that caching
is not currently active, rather than repeating the old app's unverified
assumption.

This ADR does not pick Gemini or any other provider — that is D9 territory,
re-opened per the spec's decision-inheritance table and decided when Phase 8
starts. Whichever cloud adapter ships first inherits this same
verify-before-assuming rule.

## Alternatives rejected

- **Assume caching works, inherit the old cost model as-is.** Rejected: it was
  explicitly never confirmed, and shipping a budget or price estimate based on
  an unverified assumption misleads whoever reads it — the same "it should
  work" the plan's own working rules reject for exit criteria in general.
- **Decide now, without Phase 8, by reading provider documentation alone.**
  Rejected: implicit caching activation depends on exact request shape
  (`systemInstruction` vs. first user message, exact token count, provider-side
  rollout) that documentation alone does not settle — the backlog's own
  finding (a real call that proved nothing because it was under the minimum)
  is exactly the failure mode of trusting a threshold without measuring
  against it.
- **Defer the whole payload-ordering decision until caching is verified.**
  Rejected: the stable-prefix/volatile-suffix ordering (N8, non-negotiable) is
  correct regardless of whether caching activates — it is also what keeps the
  request deterministic and cheap to reason about. Only the _cost claim_ is
  gated on verification, not the payload shape itself.

## Consequences

- Phase 8's exit criteria gain one more concrete, evidenced check beyond what
  the plan already lists: a recorded `cachedContentTokenCount` result for the
  shipped provider, over the threshold, in [`docs/progress.md`](https://github.com/csdev19/invisible-assistant/blob/f1b179aa46f89f0cd79d9130a8aebabaea537553/docs/progress.md#adr-0007--the-verification-procedure-real-and-runnable-not-run).
- Any pricing/budget documentation written before Phase 8 completes must not
  state or imply that caching reduces cost — that claim is unverified until
  this ADR's test runs.

## Non-goals

- Choosing the reasoning provider (Gemini vs. an alternative) — separate,
  re-opened D9 decision at Phase 8.
- Benchmarking caching across every provider TanStack AI could adapt to. Only
  the provider that actually ships needs this verification; a second provider
  added later repeats the same test before its cost model is trusted.

## What would reopen this

- The shipped provider's caching behaviour changing after a vendor-side update
  — re-run the same verification, do not assume the earlier result still
  holds indefinitely.
- Adding a second cloud provider — repeat this ADR's verification for it
  before trusting its cost model too.

## Amendment (2026-10-16): still not run, and now three providers to cover

`apps/desktop/src/main/ai/prompt-caching-verification.test.ts` still exists and is
still skipped without `GEMINI_API_KEY`. Nothing in the repository records a real
run, so the cost model must still not assume caching. This ADR predates the
OpenAI and Anthropic providers (ADR-0030, ADR-0031; `openai-provider.ts`,
`anthropic-provider.ts`). Its rule that each provider repeats the check applies
to them, and no equivalent verification exists for either. `anthropic-usage.ts`
reports billed usage; it does not prove a cache hit.

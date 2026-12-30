# ADR 0075 — Local and BYOK use a software license after a five-useful-session trial

- **Status:** accepted product direction by the owner (2026-10-21; trial mechanics, early access and offline direction settled in a second owner review the same day, before this record was first committed); implemented only as public copy: the site says "free during early access" and shows no Cloud price ([#258](https://github.com/csdev19/invisible-assistant/pull/258)). No trial, grant or enforcement runs. Prices, offline validity/renewal/recovery, and early-access dates and notice remain open in the linked spec. No new public agreement or payment capability is created by this record. Amended 2026-10-23: plan selection closed in the API and dashboard during early access (PR [#275](https://github.com/csdev19/invisible-assistant/pull/275)). **Amended in part 2026-12-30 by [ADR-0095](0095-free-sessions-before-a-license.md):** the pool is now 3 local sessions plus 5 per account; decisions 8 and 9 (no trial spending or count in early access, online authorization at session start) are superseded, and a summary requested from History no longer counts. Desktop main wired (step 03); screens and the server claim endpoint are not built.
- **Date:** 2026-10-21
- **Supersedes in part:** [ADR-0053](0053-launch-pricing-and-question-allowance.md), its free Local/BYOC and unconditional fallback rules; [ADR-0070](0070-cloud-usage-is-metered-in-credits.md), its preserved free Local/BYOK premise and unconditional fallback. Cloud credit accounting remains separate and proposed.
- **Relates to:** [ADR-0054](0054-an-account-for-every-mode.md), [ADR-0052](0052-polar-billing-behind-a-port.md), [ADR-0046](0046-website-accounts-on-better-auth-and-neon.md).
- **Spec:** [Licensed access and measurement](../specs/2026-10-21-licensed-access-and-measurement/README.md); existing pricing backlog [#183](https://github.com/csdev19/invisible-assistant/issues/183).

## Context

The first public web release describes Local and BYOK as free, matching ADR-0053. The owner clarified that the software itself should support a subscription, even when Yui does not pay for inference. Free use should let people experience genuine value without becoming a promise of perpetual free access. Local may be treated more generously; ordinary BYOK trial extensions are not wanted. Future sponsorship may fund access without removing the operator's ability to manage the offer.

Current plan rows are not a licensing system: plan selection changes status without payment, old 14-day/$8/$24 constants remain, and answering ignores entitlement. Neither public wording nor those fields prove enforcement exists.

## Decision

1. A Yui software license covers **Local and BYOK**. BYOK provider charges are separate. Monthly/annual subscription pricing is to be finalized; no existing number is adopted here.
2. The standard free trial is **five useful sessions in one shared pool per account**, usable in Local or BYOK, regardless of their duration or number of requests. A session counts, once, when an explicit user action (Ask, Explain, Recap or a requested summary) delivers its first AI result. Transcription alone, the scripted practice, readiness tests, failed attempts and the automatic post-session digest never count; transcription-only use is accepted without consumption.
3. Additional **Local-only** promotional access may be offered. It must not silently extend BYOK or reset the base trial. A future sponsored program needs an explicit scope and offer; it is not an ordinary BYOK trial extension.
4. Free access is conditional/promotional, not perpetual. Future offers and subscription requirements can change with truthful effective dates, notice and respect for existing paid commitments. A free account never automatically becomes a charge.
5. Ordinary trial exhaustion or access-policy changes do not impose a mid-session duration cutoff. The restriction is applied at the boundary for new use. Offline and recovery details must not smuggle in a hidden time limit.
6. Use an account-owned access model. Perfect prevention of multiple-account abuse or modified clients is not a launch requirement. Accept the enforcement limit instead of collecting invasive identity evidence.
7. Local/BYOK are no longer unconditional free fallbacks for exhausted Cloud usage. Future fallback must check a valid software entitlement; it must also honor confidentiality and model readiness.
8. While no purchase works, the public release is an explicit **early-access promotion**: a separate grant that spends no base trial, shows no trial countdown and promises no permanent free access. Enabling checkout does not end it; the transition needs a notice and an effective date.
9. The trial is authorized **online at session start**. Paid access works offline through a **signed, bounded authorization**; its validity period, refresh cadence and recovery are open, and no existing constant is adopted for them.
10. Expiry blocks new licensed use; **existing local content stays readable and exportable**.

## Alternatives rejected

- **Local and BYOK free forever:** conflicts with the owner's maintenance-funded software business.
- **Meter all free use by minutes or questions:** rejected for this Local/BYOK trial; the owner wants five useful sessions without duration limits. Hosted Cloud costs are a different meter.
- **Perfect multi-account enforcement:** disproportionate complexity and data collection before product validation.
- **Replace free with paid wording only:** leaves copy inconsistent with access and old domain state.
- **Global unrestricted free/paid switch in analytics:** couples authorization to optional telemetry and loses paid/grant history.
- **Count a session at its first transcript segment:** an accidental transcript would spend a unit and the rule is harder to explain than “Yui answered something you asked.”
- **Let the automatic post-session digest count:** it would spend a unit at close for a session the user never asked to use for inference.
- **Closed beta instead of public early access:** safer for price learning, but the owner wants people using Yui now.

## Consequences

New domain/access contracts, migration, session qualification, concurrency and offline behavior must be designed before enforcement. Public copy, terms, privacy disclosures and app states must move together with the relevant implementation. The owner can be generous through explicit grants, not undocumented exceptions. A session can remain open for a long time; this is an accepted consequence of the no-duration-limit product direction.

Read/export after expiry and a separate early-access grant, first proposed by the design, were adopted by the owner in the second review (decisions 8 and 10). Transcription-only use without consumption is an accepted consequence of decision 2, not a gap to close with time limits. Prices, renewal/update rights, Cloud packaging, promotion dates and offline validity remain open.

## Non-goals

Implementing billing, selecting a new payment provider, adopting a licensing SaaS, guaranteeing DRM, changing Cloud credit weights, syncing user content, or publishing final legal clauses. No promise that every released offline binary can be remotely disabled immediately.

## Reopen condition

Revisit if observed activation/conversion shows five sessions do not let people evaluate Yui, if long-lived sessions defeat the business in practice, or if a funded offer changes who pays. Changing the duration rule requires a new explicit owner decision, not an implementation workaround.

ADR-0053's documented reopen conditions concern Cloud cost/conversion calibration; no such evidence is claimed here. The change follows a newly clarified owner business requirement. ADR-0070's credit-calibration conditions are not invoked; only its free-access assumption is replaced.

## Amendment (2026-10-23)

Plan selection, switching and cancelling are now closed while billing is not live (decision 8). The API answers 403 on `PUT /account/plan` and `POST /account/plan/cancel` (`PLAN_SELECTION_OPEN` in `packages/domain`), and the dashboard's Plan and Billing tabs show an early-access state with no price, trial or charge.

Still not built: the trial, grant, ledger and Polar checkout ([ADR-0052](0052-polar-billing-behind-a-port.md)). Existing plan rows are untouched and still returned by `GET /account`; the web ignores them.

To reopen plan selection, flip `PLAN_SELECTION_OPEN` once ADR-0052's checkout exists, with the notice and effective date decision 8 requires.

## Amendment (2026-12-30)

[ADR-0095](0095-free-sessions-before-a-license.md) changes the free allowance: **3 sessions per Mac
without an account, then 5 per account**, spent locally first, for a total of 8. It supersedes
decision 8's rule that early access spends no trial and shows no count, and decision 9's online
authorization at session start. Kept: one pool for Local and own keys (decision 2), no cut in an
open counted session (decision 5), and local content staying readable and exportable after the
limit (decision 10). The per-account 5 stay. The useful-session rule is narrowed: an answer, an
explanation or a live recap spends a session; a summary requested from History is checked but
never spends one.

After the 8, `soft` is the shipped direction until a license can be bought: answers continue and a
notice is shown. `hard` is built and tested but off. On the day licenses open, each account that
spent sessions in early access gets its 5 back once; that is planned and built with billing.

**Policy only at step 01, desktop main wired at step 03:** the pure policy and ledger store live
in `packages/overlay-core` and `apps/desktop` main; desktop main now checks Ask, Explain, live
Recap and manual History actions and queues account claims. No screen shows a count, gate or
notice yet, and the server claim endpoint is not built, so the account's 5 is not yet enforced
against a server; the 3 local sessions and the queue are live in main.

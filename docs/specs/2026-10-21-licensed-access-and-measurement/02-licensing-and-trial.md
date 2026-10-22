# Software licensing, trial, and operator control

> Product direction and trial mechanics accepted by the owner (second review, 2026-10-21); reservation, recovery and offline details remain proposed where marked. No prices, payment capability, or five-session enforcement are live because of this document.

## Settled by the owner

- The software license covers Local and BYOK and supports ongoing maintenance/updates.
- The base offer is **five useful sessions**, with no session-duration limit and no per-answer limit for Local/BYOK.
- Additional Local access is possible. Routine BYOK trial extensions are not part of the offer.
- Free access is not a perpetual entitlement. The operator wants to be able to introduce or change subscription requirements and potentially fund access through sponsorship later.
- Perfect prevention of multiple-account reuse is not a launch requirement. Tolerating imperfect enforcement does not advertise evasion as an authorized use.
- One shared pool of five useful sessions per account, usable in Local or BYOK. A new installation, provider choice or tier switch never creates a new pool.
- A session counts when an explicit user action delivers its first AI result (rule below). Transcription-only use is accepted without consumption.
- Promotional extensions can authorize Local only.
- Existing local content stays readable and exportable after access expires.
- The trial is authorized online when a session starts. Paid access works offline through a signed, bounded authorization; its validity period, refresh cadence and recovery are still open, and the old 14-day device constant is not approved for it.
- Until checkout works, the public release runs as an explicit early-access promotion (rules below).

Monthly and annual subscriptions are the intended commercial shape from the conversation. Prices, discounts, exact update entitlement after cancellation, and Cloud bundling remain unapproved. No existing numeric constant becomes a new price by accident.

## Trial semantics (owner-decided 2026-10-21)

**One shared pool of five sessions**, usable in Local or BYOK, followed by optional Local-only grants. This avoids “five plus five” ambiguity and makes a Local extension visibly different from a replenished BYOK trial. A new installation or provider choice never creates a new pool.

**A session counts at the first AI result of an explicit user action.** Yui counts a session, once, when it delivers the first result of something the user asked for: Ask (including Assist me and Analyze screen), Explain, Recap, or a summary the user requests from History (“Summarize again”, “Summarize missing”). The following never count: transcription alone, the scripted onboarding practice, key or model readiness tests, and attempts that fail or are cancelled before delivering a result.

**The automatic post-session digest does not count.** Ending a session fires a background digest nobody requested (`apps/desktop/src/main/session/session-manager.ts`, `closeSession` → `runDigestDetached`). That background work must never be the first consumption of a session the user did not ask to use for inference; otherwise an accidental transcript would still spend a unit at close. If the user later requests a summary of that session, the session may be counted then; if it was already counted, nothing more is consumed.

**Transcription-only use is accepted without consumption.** This is a deliberate choice, not an enforcement gap: someone who uses Yui purely as a transcriber and never asks anything spends no trial. Do not add duration limits, idle cutoffs or transcript thresholds to compensate.

Rejected alternatives: counting at the first durable transcript segment (an accidental transcript spends a unit and the rule is harder to explain); letting the user mark a session useful (users can decline forever; keep it as feedback, not the ledger).

No text is uploaded to prove usefulness. Main reports only the agreed milestone kind and opaque accounting identity. A modified client can lie; this is ordinary first-party enforcement, not DRM-proof verification.

## Proposed lifecycle

1. **Before Start:** authenticate the account; evaluate available tier, readiness and access. Obtain a server-authorized reservation or an approved offline authorization. Explain whether the session uses trial, Local extension, promotion, or paid access.
2. **Started, not useful:** one trial unit is reserved but not consumed. A permission failure, failed model setup, empty canceled session, scripted practice, or a session that ends with transcription only releases it.
3. **Useful:** when the first AI result of an explicit user action is delivered, confirm the same reservation exactly once and persist the local milestone before attempting remote delivery. Further answers, pause/resume, engine retries and the automatic digest do not consume more units.
4. **Closed:** reconcile the final outcome. A duplicate close or confirmation returns the original result. Do not automatically refund a useful session solely because a later answer failed.
5. **Next session:** when the base pool is exhausted, use an applicable Local-only grant or require a license. Never reset the base pool.

**Concurrency and recovery are implementation blockers:** reserve atomically across devices; bind reservations to the authenticated account and conversation identity; never release a reservation just because the network disappeared after usefulness. Define reservation expiry, late confirmations, crash recovery and orphan resolution before enforcing the fifth-session boundary. A naive TTL can reissue a unit that a long-running offline session already consumed.

**Tier switching:** a Local-extension session switching to BYOK must acquire a valid BYOK-capable grant before the first BYOK action. If a base-trial unit is needed, it can consume at most one for that conversation. The Local grant never implicitly upgrades. Protect Ask, Explain, recap/digest and historical re-generation, not only the main Start button. Exact authorization of fresh inference outside a conversation is unresolved; do not ship a bypass through History or a screen-only surface.

## No time limit: an intentional trade-off

A single session can stay open for a very long time. The owner explicitly accepts duration-independent use because Local/BYOK do not use Yui's inference servers. Do not introduce an idle cutoff, maximum duration, answer quota, or forced restart disguised as an implementation detail. Explain that this weakens conversion pressure. Actual hosting, account operations, model distribution, diagnostics and support still have costs; they are not literally zero.

When the app crashes, distinguish resuming the same persisted conversation from starting a new one. No permanent “resume token” that can authorize unrelated new conversations. The recovery contract must reconcile this with no duration limit; if stronger boundaries are wanted, return to the owner.

## Promotional and sponsored access

Recommended model: explicit, scoped grants with a reason, policy version and effective dates. Local extensions add Local permission only; they do not alter historic trial consumption. A future funded/sponsored program is a separate commercial decision, not a hidden BYOK trial-extension control.

Early access is **owner-decided (2026-10-21)** as the first public state while no purchase works: a separate promotional grant, recorded apart from the five-session base trial, with no trial countdown shown during the grant and no promise of permanent free access. Show “Free during early access,” the scope and the transition notice. Enabling checkout does not end the promotion by itself; the transition needs a notice and an effective date, defined once charging is possible. Still open: the cohort definition, dates and the notice channel. A closed beta was considered and set aside because the owner wants people using Yui now; this generosity delays willingness-to-pay evidence, which the owner accepts.

An authenticated operator workflow may later issue/revoke grants or schedule policy changes. Start with an auditable restricted administrative operation; a new admin UI is not approved. Record actor, reason, affected grant, policy and effective date. Never use a PostHog flag as the source of access authority.

## Paid access and offline behavior

- Keep ADR-0052's distinction: payment provider confirms purchases; Yui owns access rules. Payment events must be verified, idempotent and ordered. Checkout redirects and `selectPlan` cannot grant access.
- Cancellation keeps access through the paid period (recommended); expiry blocks new licensed work but leaves local reading and export available (owner-decided). No automatic conversion from trial to payment.
- **Owner-decided:** the trial is authorized online at Start; there are no preallocated offline trial units. Paid access uses bounded, signed authorization snapshots validated in main. Never keep a renewable client-only free counter.
- **Not settled:** the validity period of a paid snapshot, its refresh cadence and the recovery path when it expires while offline. The current 14-day device constant is not approved for this purpose and is not evidence of enforced offline licensing.
- Remote policy changes cannot instantly reach an offline device. Stronger immediate control requires more online dependence. Describe this honestly instead of promising both permanent offline operation and immediate revocation.
- Network failure must not masquerade as logout or paid expiry. Expired authorization needs a distinct reconnect state. Preserve an already authorized live session through ordinary refresh failure.

## Decisions required before enforcement

Rows marked **Decided** were settled by the owner on 2026-10-21 (second review); the remaining open parts are named in the same cell.

| ID  | Open choice                                            | Recommended direction                                                                                                 | Consequence if unresolved             |
| --- | ------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------- | ------------------------------------- |
| L1  | Shared pool or five per tier                           | **Decided:** shared five-session pool                                                                                 | —                                     |
| L2  | Useful-session trigger                                 | **Decided:** first AI result of an explicit user action; automatic digest excluded                                    | —                                     |
| L3  | Offline trial and paid refresh                         | **Partly decided:** online trial at Start; signed bounded paid snapshot. Open: validity, refresh cadence, recovery    | No paid-offline enforcement rollout   |
| L4  | Screen-only and post-session new inference             | Explicit session/authorization boundary without charging twice for closing work                                       | No unmetered alternate entry point    |
| L5  | Prices, billing intervals and update rights            | Monthly/annual license, exact values later                                                                            | No checkout or public numeric price   |
| L6  | Early-access cohort, dates, notice, trial preservation | **Decided:** separate promotional grant, base trial untouched, no fake countdown. Open: cohort, dates, notice channel | No published end date                 |
| L7  | Existing accounts and versions                         | Explicit migration grant/notice; no retroactive usage estimate                                                        | Do not count old calls as spent trial |
| L8  | Unlicensed read/export and emergency restrictions      | **Decided:** read/export preserved after expiry. Open: emergency/security restriction UX                              | Capability boundary needs design      |

Detailed ADR rationale: [ADR-0075](../../adr/0075-software-license-and-five-useful-session-trial.md).

# Licensed access, launch measurement, and product trust

> **Implementation (2026-10-22):** slice A in part — the site's Download buttons point at the verified 0.3.1 DMG (`feat/web-enable-download`), and the landing and sign-up copy say "free during early access" with Yui Cloud shown without a price or allowance (`feat/web-early-access-copy`). Not yet: the dashboard's plan, billing and FAQ copy, the desktop's trial strings, Terms and Privacy, and every other slice.
>
> **Status:** design packet, 2026-10-21. Owner-approved product direction; detailed contracts remain proposals where marked. A second owner review the same day settled the trial mechanics, early access and the offline direction (see [Owner decisions](#owner-decisions-second-review-2026-10-21)); launch blockers outside the design are tracked in [10-launch-readiness.md](10-launch-readiness.md). No licensing enforcement, analytics, sync, payment integration, or public policy change is implemented by this packet. Baseline inspected: `553d8a8` on `main`. Authoring model: GPT-6 Astra, selected by the owner. Intended next readers: Claude Design, then Claude implementation.

## Summary (one minute)

Yui should be easy to download and genuinely useful to try, without promising perpetual free use. One software subscription covers Local and BYOK. The base trial is one shared pool of five useful sessions per account, independent of their duration; a session counts when an explicit user action (Ask, Explain or a requested summary) delivers its first AI result. Local may receive additional promotional access, BYOK does not receive a routine trial extension. Until checkout works, the public release runs as an explicit early-access promotion. The operator can change future free offers or sponsor access while respecting paid commitments. Measure acquisition and account activity on the web, and offer minimal, initially disabled desktop diagnostics. Optional prompt portability is a separate design candidate, not telemetry.

| Decision                                                                                  | Why                                                                                              | Record                                                                                       |
| ----------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------- |
| Public download, account before use                                                       | Reduce download friction while retaining account-owned access                                    | Reuses ADR-0054; download design below                                                       |
| License covers Local and BYOK; five useful sessions                                       | Charge for the software, not the user's own inference                                            | [ADR-0075](../../adr/0075-software-license-and-five-useful-session-trial.md), new            |
| Local-only extensions; explicit promotional/sponsored grants                              | Be generous without accidentally promising free BYOK forever                                     | ADR-0075                                                                                     |
| One shared pool; a session counts at the first AI result of an explicit user action       | Easy to explain; transcription alone and the automatic post-session digest never spend a session | ADR-0075, decision 2 (owner, second review)                                                  |
| Early access is a separate promotion until checkout exists                                | Nobody is sent to a dead Subscribe button; no fake countdown                                     | ADR-0075, decision 8                                                                         |
| Online trial authorization at Start; signed bounded offline authorization for paid access | No renewable client-only counter; paid users keep working offline                                | ADR-0075, decision 9; validity and recovery open                                             |
| Existing local content stays readable and exportable after expiry                         | History is never held hostage                                                                    | ADR-0075, decision 10                                                                        |
| Operational account/access records separate from optional analytics                       | Disabling analytics must not reset or bypass the trial                                           | [ADR-0076](../../adr/0076-operational-access-records-and-optional-product-analytics.md), new |
| Minimal account-linked measurement; desktop opt-in                                        | Learn what works without collecting conversation content                                         | ADR-0076, technical contract proposed                                                        |
| Prompt-only sync explored separately                                                      | Portability uploads user content and has a different consent boundary                            | No sync ADR yet; candidate only                                                              |

## Open questions

The detailed question register lives in [licensing](02-licensing-and-trial.md#decisions-required-before-enforcement), [measurement](04-measurement-and-errors.md#open-implementation-decisions), and [sync](06-profile-portability.md). Principal blockers: the validity period, refresh cadence and recovery of paid offline authorization; price and renewal terms; the early-access cohort, transition notice and effective date; legal operator facts; and analytics retention/consent configuration. Five sessions, no duration cutoff, the shared pool, the useful-session trigger and early access as a separate promotion are settled; do not reopen them as defaults. Release, checkout and legal-fact readiness are tracked in [10-launch-readiness.md](10-launch-readiness.md).

## Out of scope

Implementing or deploying the proposals; publishing new legal agreements; setting prices; opening checkout; introducing a new app/package; uploading profiles; automatic agent dispatch; claiming live verification. No new PR or commit is part of this handoff.

## Failures this design must protect against

- A customer interprets Local or BYOK as permanently free.
- Analytics opt-out, reinstall, logout, tier switching, or selecting a plan replenishes access.
- A failed setup consumes the trial, or exhaustion interrupts a live conversation.
- An expired license hides or deletes existing local records.
- Trial telemetry becomes the billing ledger, or a checkout redirect grants paid access.
- An anonymous download is reported as a known person or a completed installation.
- Prompts, secrets, or conversation content enter analytics or diagnostic payloads.
- A prototype, green unit suite, or release tag is mistaken for a verified production flow.

## Reading route

1. [Domain language and ownership](01-domain.md): definitions and invariants used by every other document.
2. [Licensing and trial](02-licensing-and-trial.md): access rules, operator control, state transitions, open decisions.
3. [Download and offer](03-download-and-offer.md): public journey, copy, and early-access experiment.
4. [Measurement and errors](04-measurement-and-errors.md): what to collect, why, and what #45 does not solve.
5. [Legal alignment](05-legal-alignment.md): changes needed in terms/privacy and draft wording.
6. [Profile portability](06-profile-portability.md): separate candidate scope and its trade-offs.
7. [Verification and delivery](07-verification-and-delivery.md): sequencing and evidence required to ship.
8. [Claude Design review prompt](08-claude-design-prompt.md): copy with documents 00–07 attached (00 means this README).
9. [Claude implementation handoff](09-claude-implementation-handoff.md): gated execution instructions.
10. [Launch readiness](10-launch-readiness.md): release diagnosis and the commercial pending items with candidate values.

For an adversarial technical review, use the separate [audit brief](../../audits/licensed-access-and-measurement.md).

## Owner intent and evidence classification

**Owner decisions, translated and condensed from the 2026-10-21 conversation:** retain control over free access; charge a license for Local and BYOK to support maintenance and updates; give five useful sessions with no duration limit; allow extra Local generosity but not ordinary BYOK extensions; tolerate imperfect multi-account enforcement rather than build invasive anti-abuse machinery; add useful web measurement; keep desktop measurement minimal and initially disabled; consider portable profile prompts; have Astra prepare a folder with clear domain definitions for Claude to review and execute.

**Owner hypotheses:** developers may find Yui especially useful in technical interviews; a sponsor might eventually fund access for others. These are motivation and possible future distribution, not measured outcomes or a promised interview result. Use cases remain subject to the rules of the setting.

**Agent recommendations adopted by the owner in the second review (2026-10-21):** one shared five-session pool; a separate grant for early access; read/export access after expiry; online trial authorization at Start; signed, bounded offline authorization for paid access. The owner changed the useful-session trigger to the first AI result of an explicit user action (the agent had proposed transcript-or-answer). **Still proposals:** the event catalog, the offline validity/refresh/recovery details, reservation and recovery mechanics, and the prompt-portability option.

## Owner decisions (second review, 2026-10-21)

1. **Close the design and open a documentation PR** with these decisions applied: one shared five-session pool per account; promotional extensions for Local only; read and export of existing content after access expires; trial authorized online at session start; paid access offline through a signed, bounded authorization whose validity, renewal and recovery remain open (the old 14-day constant is not approved).
2. **Useful-session trigger:** a session counts when Yui delivers the first AI result of an action the user requested (Ask, Explain, a requested summary). Transcription alone, the scripted practice, key tests and attempts that fail before a result never count. The automatic post-session digest must not be the first consumption of a session; a later requested summary may count it then, without double counting. Transcription-only use is accepted without consumption; no duration limits compensate for it.
3. **Early access first:** while no purchase works, the public release is an explicit, separately modelled early-access promotion that spends no base trial, shows no fictitious counter and promises no permanent free access. Enabling checkout does not revoke it; the transition gets a notice and an effective date.
4. **Two fronts:** distribution (release retry, installer, signing, public URL before enabling Download) and commercial (price, Polar eligibility, checkout/webhooks, legal facts presented as candidates, never copied from Kaipu or taken from old code). Yui Cloud is not required to sell the Local/BYOK license.
5. **Claude Design after these updates,** focused first on download, offer, early access and the transition to license; exhausted-trial and expired-license states are designed but do not block the first early-access launch. Implementation runs on Claude afterwards.

## Existing material to reconcile

- Backlog [#183](https://github.com/csdev19/invisible-assistant/issues/183) already owns pricing/billing, but its body still describes free Local/BYOC and a Cloud-question trial. This packet is the newer owner direction; updating that issue is a later publishing action. [#235](https://github.com/csdev19/invisible-assistant/issues/235) owns answering/credits; [#202](https://github.com/csdev19/invisible-assistant/issues/202) owns legal facts.
- No `docs/roadmap.md` exists at the inspected baseline. Do not invent a shipped roadmap.
- [Previous pricing spec](../2026-10-18-yui-pricing-design.md) and [account gap plan](../../plans/2026-10-19-account-sign-in-and-billing-gaps.md) contain superseded assumptions. Re-read code, not their old status tables, before implementation.
- ADR-0053 and ADR-0070's free Local/BYOK and unconditional fallback are replaced in product direction by ADR-0075. Cloud credits remain a separate proposed mechanism. No approved License price exists.
- ADR-0013's anonymous-installation-only design needs the explicit extension in ADR-0076. Main-process-only, opt-in, confidentiality protection, and sanitization remain.

## Research used

- [Kaipu Cloud terms](https://kaipu.app/legal/cloud-terms), read this session: discretionary promotional capacity, notice, proportionate restrictions, no automatic payment. This is a policy reference, not permission to copy product code or import storage rules.
- [Raycast Pro](https://www.raycast.com/pro), read in the preceding audit: BYOK can coexist with a paid software plan; not evidence for Yui's price or conversion.
- [PostHog identity](https://posthog.com/docs/product-analytics/identify), read in the preceding audit: consistent account identity and reset on logout. Not a license to deanonymize every download.
- [Keygen offline licenses](https://keygen.sh/docs/choosing-a-licensing-model/offline-licenses/), read this session: signed, expiring entitlement snapshots are an established pattern. No Keygen dependency/vendor adoption is proposed.
- Hub [legal guidance](https://github.com/csdev19/general-knowledge/blob/main/legal/README.md), [observability](https://github.com/csdev19/general-knowledge/blob/main/architecture/observability.md), [desktop analytics](https://github.com/csdev19/general-knowledge/blob/main/desktop/analytics-and-flags.md), and [product marketing](https://github.com/csdev19/general-knowledge/blob/main/product/product-marketing-playbook.md). Hub material was read through GitHub because the configured local checkout does not exist on this machine. Yui keeps ADR-0013's deliberate main-only deviation from the generic desktop recipe.

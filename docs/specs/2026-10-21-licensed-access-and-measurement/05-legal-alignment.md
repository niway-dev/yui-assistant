# Legal and public-document alignment

> Requirements and draft clauses for review, not a published agreement or a finding of legal enforceability. Keep current public pages truthful until behavior changes. Reusable guidance: [hub legal documents](https://github.com/csdev19/general-knowledge/blob/main/legal/README.md).

## What “control of the software” means

Yui may offer limited/promotional access, define eligibility, introduce a subscription for continued new use, change future promotions, and grant sponsored access. A free promotion is not a perpetual license. This does not automatically charge a customer, confiscate their content, erase purchased periods, or guarantee instantaneous revocation of offline/modified clients.

**Terms** govern access, subscription and changes. **Privacy** describes the data processed to operate those rules. Putting a licensing reservation in the privacy policy alone does not define or implement the commercial agreement.

## Kaipu reference: adapt the principle, not the product

The owner supplied [Kaipu Cloud terms](https://kaipu.app/legal/cloud-terms), version 2026-10-19. Read this session: promotional capacity may change; ordinary reductions normally have at least 15 days' notice; shutdown normally has at least 30 days; no automatic paid conversion; multi-account evasion is prohibited. These are Kaipu's commitments, not Yui's.

Yui's existing Terms already normally promise 30 days for material terms changes (`terms-of-service.tsx`, `changes`). Recommended: retain that ordinary 30-day transition instead of importing Kaipu's shorter quota period. Exact promotion-specific notices need owner/legal confirmation and an operational delivery channel. Do not copy Kaipu's 250 MB, file deletion, inactivity, public sharing, or local-without-account clauses: Yui has different behavior.

## Reconciliation matrix

| Surface                      | Current evidence                                                                   | Required change at implementation                                                                                                             |
| ---------------------------- | ---------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| Terms: software/plans        | `terms-of-service.tsx:90–115`: ownership, free allowances may change, no sales yet | Define subscription license for Local/BYOK, five-session offer, scope of Local promotions, no perpetual free grant                            |
| Terms: account               | `terms-of-service.tsx:43–54`: one account/person, no sharing to bypass limits      | Clarify intentional quota evasion without promising perfect detection or invasive identity checks                                             |
| Terms: change/suspension     | `terms-of-service.tsx:99–105,127–132,155–161`                                      | Distinguish ordinary commercial changes, paid periods, exhaustion and urgent security/abuse action                                            |
| Terms: ownership             | `terms-of-service.tsx:82–86`                                                       | Preserve ownership and local content access; no remote deletion for ordinary license expiry                                                   |
| Privacy: account/use         | `privacy-policy.tsx:63–83,143–149`                                                 | Describe minimal trial/grant/device/acceptance records, purpose, providers and retention                                                      |
| Privacy: cookies/diagnostics | `privacy-policy.tsx:153–187`: no web analytics, no desktop telemetry               | Change alongside real consent and collection; explicit opt-in desktop, identity linkage and exclusions                                        |
| Privacy: content             | `privacy-policy.tsx:32–60`                                                         | Keep Local/BYOK content routing accurate; change only if separately approved sync or Cloud ships                                              |
| Retention/deletion           | `privacy-policy.tsx:191–202`                                                       | Explain operational ledgers, consent/preferences and optional analytics deletion; do not claim backend deletion workflows exist without tests |
| Legal facts/version          | `legal-facts.ts:19–24,35`                                                          | Confirm operator, location, contact, governing law; version and archive actual published changes                                              |
| Landing/onboarding/dashboard | Free labels, old day/question counters and prices                                  | Same offer, effective date, access reason and extension rules as the service                                                                  |

All four operator facts are null at the inspected baseline. Kaipu names Niway S.A.C., Lima, Peru and contacto@niway.dev; treat these as candidates to confirm for **Yui**, not a verified transfer of legal facts. Backlog #202 remains relevant.

## Draft clauses to refine before publication

### Trial and promotional access

> Yui may offer trial or promotional access to its software. The standard trial includes five useful sessions; a session counts when Yui delivers the first result of an action you request, under the counting rules shown in the app. Sessions are not limited by duration. Trial access does not renew automatically or grant permanent free use. Additional promotional access may apply only to Local mode; it does not extend Bring Your Own Key access unless a separately stated offer expressly provides that access.

The last phrase covers a future separately approved sponsored offer, not a routine BYOK trial-extension path. Do not publish “standard trial” until L1/L2 and enforcement are implemented.

### Continuing with a license

> After your applicable free access ends, a paid Yui license is required to start new licensed use in Local or Bring Your Own Key mode. Your AI provider's fees are separate. Any price, billing interval, renewal, cancellation and included benefits will be shown before purchase. Free access never converts into a paid subscription without your express agreement.

### Changes to free access

> We may change the eligibility, scope or availability of free and promotional offers, or require a subscription for continued use. For ordinary material changes affecting existing users, we will state the change and effective date in advance through the notice channels described in these terms. Changes to already-purchased access follow the applicable purchase terms and mandatory rights. Expiry of a promotion does not transfer ownership of your content to Yui or delete your local files.

Final text must use the approved notice period, not vague wording that defeats the existing 30-day commitment. Restriction is not a charge. Provide a working review/contact path for incorrect restrictions.

### Operational data versus optional diagnostics

> Yui processes account and access records to sign you in, determine your licensed or promotional access, and prevent duplicate trial use. These records do not include your conversation audio, transcript, screenshots or profile instructions. Optional product analytics and desktop diagnostics are separate; disabling them does not change your access allowance. Desktop diagnostics are off until you enable them.

Validate every exclusion against the final payload and every provider/retention statement against deployed configuration. Do not call account-linked IDs anonymous.

## Acceptance, publication and later sync

Proposed: store accepted Terms version, timestamp and account action separately from optional analytics consent. Links beside signup are not evidence of acceptance recording. Version updates must have an archive and a material-change notification process, not merely a changed date constant.

Prompt sync would upload user content. If approved later, add its scope, purpose, retention, deletion and conflict behavior before enabling it; do not hide that under “diagnostics.” Existing interview/rules-of-use language stays consistent with actual marketing; no guaranteed outcome or permission to ignore a venue's rules is introduced by licensing.

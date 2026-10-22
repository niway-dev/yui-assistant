# Domain language and ownership

> Proposed operational contract; no new schema or runtime behavior exists yet. Read the [packet summary](README.md) first. Product commitments are recorded in ADR-0075; technical choices below require review.

## Vocabulary

| Term                   | Exact meaning                                                                                                               | Must not mean                                                                                                                             |
| ---------------------- | --------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| Account                | The authenticated Yui customer identity                                                                                     | A browser, installation, or inferred human identity across multiple accounts                                                              |
| Authentication session | A browser/desktop credential lifecycle                                                                                      | A conversation or trial unit                                                                                                              |
| Installation           | One app installation with its own diagnostic identity                                                                       | The account or a permanent hardware fingerprint                                                                                           |
| Registered device      | A server-side Mac activation associated with an account                                                                     | Proof of payment, or proof a download finished                                                                                            |
| Conversation session   | One user-started Yui work session, including quick calls                                                                    | A meeting detected in another application, or an authentication session                                                                   |
| Session run            | An execution/recovery attempt within a conversation session                                                                 | A fresh trial unit on every engine restart                                                                                                |
| Useful session         | A conversation session in which an explicit user action (Ask, Explain or a requested summary) delivered its first AI result | Transcription alone, the automatic post-session digest, a scripted practice, a key test, a failed attempt, or an individual model request |
| Answer tier            | Where inference runs: `LOCAL`, `BYOK`, `CLOUD`                                                                              | A subscription or entitlement                                                                                                             |
| Software license       | Paid permission to use Yui's Local and BYOK functionality during the purchased term                                         | Payment for BYOK API calls or a perpetual license                                                                                         |
| Subscription           | A recurring commercial agreement and its paid periods                                                                       | A customer-selected plan label or optional analytics consent                                                                              |
| Access grant           | A scoped source of permission: paid, base trial, Local extension, early access, or sponsorship                              | A global boolean that erases why or until when access exists                                                                              |
| Entitlement            | The currently effective permissions derived from valid grants and policy                                                    | A provider SDK response, model availability, or successful checkout redirect                                                              |
| Base trial             | Five useful sessions per account in one shared pool across Local and BYOK (owner-decided 2026-10-21)                        | Five per provider, five per install, or a monthly refill                                                                                  |
| Local extension        | Additional permission that can only authorize Local                                                                         | An extra BYOK trial created by switching modes                                                                                            |
| Access policy          | Versioned rules for eligibility, grants, and effective dates                                                                | An analytics feature flag or license to rewrite paid promises retroactively                                                               |
| Cloud credit           | Future hosted-inference consumption unit                                                                                    | A Local/BYOK trial session                                                                                                                |
| Profile                | Reusable help: instructions, references, checklist templates                                                                | An analytics person profile, authentication profile, or conversation history                                                              |
| Synced prompt          | A future explicit subset of a profile's instruction text                                                                    | Automatic synchronization of the entire profile folder                                                                                    |

Use `auth_session`, `conversation_session`, and `installation` explicitly in technical payloads. Never expose the ambiguous metric “sessions” without a label in the owner's dashboard.

## Proposed ownership map

- **Account/access domain:** policies, grants, trial consumption, entitlement evaluation. Pure rules belong with the existing account domain; persistence and authenticated orchestration follow existing application/infra boundaries.
- **Desktop session domain:** the conversation identity, local value milestone, durable recovery, and prevention of duplicate reporting. It emits minimal access-accounting facts, not conversation content.
- **Answering domain:** registry availability, tier/vendor/model choices, and local-only restrictions. Entitlement is an additional permission check; payment never makes an unavailable model usable.
- **Billing adapter:** verifies purchases, cancellations, expiry and revocation. It supplies paid facts; Yui derives access. Existing `selectPlan` is intent, never proof of payment.
- **Measurement:** consumes explicit event projections; losing analytics cannot lose a license or charge a trial unit twice.
- **Prompt sync candidate:** owns uploaded content and revisions only if separately approved. It never rides the analytics transport.

No new workspace is selected here. Desktop still must not import `packages/application`; its current domain import exception is only `/answering`. Before sharing access-domain code with desktop, explicitly approve the additional export/import boundary in the implementation design. Do not work around it with a duplicated rule implementation or an unrecorded package.

## Conceptual records, not a final DB migration

| Record                 | Minimum concepts to resolve                                                                          |
| ---------------------- | ---------------------------------------------------------------------------------------------------- |
| Access policy version  | ID, effective date, eligible cohort, grant scopes, advertised allowance, transition notice           |
| Access grant           | ID, account, source, allowed tiers, validity, allowance if applicable, policy version, issuer/reason |
| Trial consumption      | Account, opaque metering-session ID, grant ID, qualification kind, state, idempotency key            |
| Authorization decision | Allowed tiers/actions, reason code, grant source, validity boundary, remaining units if applicable   |
| Paid period            | Verified provider subscription/event references, start/end, cancellation/revocation facts            |
| Terms acceptance       | Account, terms version, timestamp, relevant action; not analytics consent                            |
| Analytics preference   | Surface, preference version, enabled state; independent of entitlement                               |

Prefer additive consumption entries and explicit corrections over resetting a counter. The server must authenticate ownership; it must not trust a client-supplied account ID or client-supplied `isPaid`.

## Invariants

1. A selected plan, sign-in, permission to capture, model readiness, and license permission are separate facts.
2. An unavailable Cloud tier stays unavailable even for a paid account.
3. Five is a count of useful conversation sessions; duration and number of answers do not multiply it.
4. Retries and run recovery cannot consume the same session twice. Account switching cannot reattribute a running session.
5. Account-wide exhaustion is authoritative across devices; analytics delivery is not authoritative.
6. A Local-only grant cannot authorize a BYOK answer, recap, digest, or other inference path.
7. Ordinary expiry/reduction applies to new work at a clear boundary, not by terminating an authorized live conversation.
8. Content confidentiality never becomes a reason to upload content for licensing proof. Minimal access accounting and optional diagnostics have different purposes.
9. Revoking future use does not delete locally owned content. Proposed read/export access is a separate capability, not a full-session bypass.
10. Operator control is over access offered and granted, subject to purchase/notice terms; it is not a guarantee of immediate control over offline or modified binaries.
11. The automatic post-session digest never consumes a trial unit by itself. A summary the user later requests for that session may count it then, at most once per session.

## Baseline evidence

- `packages/domain/src/schemas/account.ts`: current plan has `kind`, `status`, `trialEndsAt`; none of the grant/ledger shape above exists.
- `packages/application/src/accounts/use-cases.ts`, `selectPlan`: selecting/reactivating a plan changes status without payment verification. Do not reuse this as authorization.
- `packages/domain/src/answering/tree.ts`, `allowedChoices`: `_entitlement` is unused at the inspected baseline.
- `apps/desktop/src/shared/types/account.ts`: desktop user snapshot has name/email but no stable account ID; Cloud usage is `untracked`. Account-linked analytics needs deliberate identity plumbing, not email-as-ID.
- `packages/overlay-core/src/profile.ts`, `ProfileDocumentFields`: instructions and confidentiality exist alongside local profile content. ADR-0048 defines the broader reusable-help concept; sync is explicitly outside its scope.

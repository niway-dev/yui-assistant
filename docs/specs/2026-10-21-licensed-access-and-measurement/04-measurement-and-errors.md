# Measurement, identity, and error visibility

> Owner wants useful web measurement and minimal desktop measurement, initially disabled. The following event and transport design is proposed, not implemented. See [ADR-0076](../../adr/0076-operational-access-records-and-optional-product-analytics.md).

## Three purposes, three boundaries

1. **Operational access records:** authenticated account creation/sign-in/revocation, entitlement/grant changes, trial reservation/confirmation, billing facts and necessary service errors. Stored by the service that owns the operation. These are needed to operate accounts/access and are disclosed; optional analytics preferences do not disable them.
2. **Optional product analytics:** visitor behavior, download clicks, onboarding outcomes and usage funnels. A projection of explicit events, not the access ledger. Web consent/storage policy must be selected before enabling collection; recommended default is optional analytics off until consent.
3. **Optional desktop diagnostics:** sanitized errors and coarse usage milestones, default off, main-process transport, disabled in confidential sessions. The user can withdraw at any time. Do not send conversation content, prompt text, keys or local paths.

An operational record is not automatically permission to export it to PostHog. Account activity can be useful to the owner in first-party reports even when marketing analytics is declined. Access policy is served by Yui's API, never fetched through an optional analytics SDK.

## Is desktop telemetry worth enabling?

Yes, as an opt-in capability: it can reveal which versions fail at permissions, downloads, model startup or answering, and where consenting users abandon setup. Keep structured local logs for every user. It is less useful if nobody reviews alerts or the sample is too small; opt-in users are not a representative population by default.

Recommend a plain optional “Help improve Yui” choice with an equally clear decline, and a settings control. No replay, DOM autocapture, automatic prompt tracing or full-screen capture. Granting microphone permission or accepting Terms never enables analytics. Native crashes before JS boots remain outside a JS error sink; evaluate minidumps separately if evidence justifies them.

## Proposed event catalog

Names are a target contract, not existing instrumentation. Each event has one authoritative producer and an event ID for deduplication; client intent and server success are distinct events.

| Event                            | Producer / truth                                                                 | Purpose                                                                    |
| -------------------------------- | -------------------------------------------------------------------------------- | -------------------------------------------------------------------------- |
| `web.page_viewed`                | Consenting browser; normalized route/locale                                      | Acquisition                                                                |
| `download.clicked`               | Consenting browser; CTA placement/platform/version                               | Download intent, not completion                                            |
| `download.requested`             | Download endpoint/CDN request, if instrumented                                   | File request; exclude bots/retries/range requests from naive unique counts |
| `account.created`                | Auth server after account commit                                                 | Registration, not each login                                               |
| `auth.sign_in_completed`         | Auth server after credential/session creation                                    | Actual sign-in, not OAuth-button click                                     |
| `auth.sign_in_failed`            | Server/client failure boundary, bounded reason                                   | Cancellation, invalid callback, provider/network failure                   |
| `auth.sign_out_completed`        | Server revocation success                                                        | Not browser close or passive expiry                                        |
| `desktop.sign_out_local`         | Desktop account adapter                                                          | Local credential removal; remote revocation may separately fail            |
| `desktop.first_launch_observed`  | Consenting desktop, stable installation marker                                   | First observed launch, not proof of first-ever installation                |
| `onboarding.completed`           | Desktop after saved completion                                                   | Activation; distinguish setup replay                                       |
| `access.session_confirmed`       | Account service after ledger commit                                              | Consumed unit; optional analytics projection only when allowed             |
| `conversation.useful`            | Consenting desktop at the first AI result of an explicit user action, no content | Product value outside trial accounting too                                 |
| `access.denied`                  | Authorization boundary with reason                                               | Trial exhaustion, expired grant, reconnect required                        |
| `billing.subscription_confirmed` | Verified payment event                                                           | Paid conversion; not success-page visit                                    |
| `app.error`                      | Sanitized error boundary / main / API                                            | Reliability by release, component, code and operation                      |

Allowed common fields: schema version, event ID, timestamp, surface, release, environment, coarse platform, stable account ID when permitted, installation ID when permitted, bounded reason/status, tier/vendor/model IDs from the registry, duration/count buckets when useful. Do not attach all fields to every event.

Never include names/emails, account-provider tokens, full URLs/query strings, OAuth code/state, profile name/slug/instructions, conversation titles, transcripts, notes, screenshots, raw provider bodies, filesystem paths or free-form user inputs. Error scrubbing must precede every external sink. An opaque ID is **pseudonymous**, not anonymous. Analytics IDs are not authentication credentials.

## Identity and confidentiality

- Web: anonymous identity only under the chosen consent policy; identify with a server-verified internal account ID after login, and reset before another account's events can be attached. Refreshing a page is not a new login.
- Desktop: distinguish installation from account. Associate with the account only while diagnostics consent is active and the account is current. Main holds identity; existing renderer snapshots lack an account ID, so avoid inventing email-based identification.
- A public anonymous download cannot always be joined to an account or later install. No fingerprinting workaround, nor authentication token embedded in a download URL.
- Confidential sessions suppress optional desktop events, including errors. Do not enqueue them for later upload. Minimal access accounting continues without content or a confidentiality/profile label; the privacy wording must distinguish this from optional diagnostics.
- Logout/account switches and telemetry withdrawal must clear pending optional events and identity context. Do not merge different human accounts just because the installation is shared.

## What to recover from PR #45

The preceding audit verified [#45](https://github.com/csdev19/invisible-assistant/pull/45) is open and unmerged. Its `posthog-sink.ts` permits only `app.started`, `ask.finished`, `ask.timeout`, `explain.finished`, `recap.finished`, plus warnings/errors. It uses installation identity with `$process_person_profile: false`; no account identity or web funnel exists there. Its PR explicitly says live PostHog delivery was not verified.

Reuse the design lessons: gated construction, per-record consent checks, confidentiality fail-closed, sanitization before sending, bounded shutdown and failures that do not break the app. Re-evaluate SDK behavior and dependency versions instead of assuming its “no queue/no retries” comments prove delivery or consent withdrawal semantics today. Main composition and profile/thread handling changed since September; do not merge the old branch wholesale.

## Error coverage

Web needs React render boundaries, unhandled JS/rejection capture, handled auth/API failure reporting, and release/source-map correlation. API needs structured sanitized errors, request IDs, duration/status, and a global unhandled path plus oRPC error hooks. Desktop needs main exceptions, renderer forwarding, engine exit/start failure, provider timeout/cancel distinctions, and update/download failures.

Report one underlying failure once per authoritative boundary; use correlation IDs to relate surfaces instead of triple-counting it. Show actionable safe messages to users. Never send raw error text automatically just because the local logger retains it. Follow the hub's [observability layers](https://github.com/csdev19/general-knowledge/blob/main/architecture/observability.md), constrained by Yui's content exclusions.

The existing `/api/v1/health` only reports process liveness. Define dependency/readiness checks and external uptime monitoring separately; a 200 response is not proof auth, DB or emails work.

## Owner views and alerts — proposed

- Acquisition/activation funnel with coverage labels and anonymous versus authenticated denominators.
- Account activity view: create, sign-in, sign-out, devices, access reason; never present currently existing auth sessions as a complete audit history.
- Errors by surface/release/component, with a test-error delivery drill and actionable alert owner.
- Trial-to-return and trial-to-paid cohorts. Exclude staff/test environments and classify promotions separately.

Start with provider dashboards/restricted reports; embedding an admin dashboard into the public web application is a separate scope decision. If an in-web owner view is built, enforce server-side operator authorization and audit access. Being signed in as a normal customer is insufficient.

## Open implementation decisions

Web consent UX/storage; analytics provider region and project; operational versus analytics retention periods; data-subject deletion across sinks/backups; allowed account-event projections; alert thresholds/owner; source-map access; whether the owner needs an embedded admin screen. No arbitrary retention promise or “all errors captured” claim is authorized yet.

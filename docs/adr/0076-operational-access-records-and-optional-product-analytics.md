# ADR 0076 — Operational access records are separate from optional product analytics

- **Status:** accepted product boundary and minimal-measurement direction by the owner (2026-10-21); detailed identity/event/retention implementation proposed, not built. Web measurement is requested; desktop diagnostics stay initially disabled. No collection is enabled by this record.
- **Date:** 2026-10-21
- **Amends:** [ADR-0013](0013-observability-and-opt-in-telemetry.md), extending its device-only diagnostic identity direction to support minimal account-linked measurement under the applicable optional consent. Its main-only desktop transport, default-off policy, sanitization and confidential-session suppression remain.
- **Relates to:** [ADR-0054](0054-an-account-for-every-mode.md), [ADR-0075](0075-software-license-and-five-useful-session-trial.md).
- **Spec:** [Measurement and errors](../specs/2026-10-21-licensed-access-and-measurement/04-measurement-and-errors.md).

## Context

The owner wants to know who signs in/out, how people reach download and first use, and what errors prevent value. PR #45 implements a proposed opt-in diagnostic sink, but remained open/unmerged at the audit; its installation IDs deliberately do not create person profiles. Current desktop logs are local. A new license trial needs reliable account-owned consumption even when optional telemetry is disabled.

An identity-bearing operational record, a product-analytics event and uploaded user content serve different purposes. Treating them as one stream either makes opt-out bypass the trial or covertly makes optional analytics mandatory.

## Decision

1. Account/access services own necessary authentication, grant, consumption and payment records. These support service operation and are disclosed independently of optional analytics. Their authoritative store is not PostHog.
2. Product analytics is an explicit, minimal projection with its own consent/retention/identity contract. Web acquisition measurement is wanted; exact web consent/storage mechanics must be approved before collection.
3. Desktop diagnostics are optional and **off by default**. Keep ADR-0013's main-process-only transport and confidentiality gates. No session replay or DOM autocapture. Nothing observed during a confidential session is queued for later optional upload.
4. Where optional measurement is enabled, support account-linked outcomes with a stable internal account ID rather than email. Keep installation and account identities distinct; reset identity context on logout/account change. This is pseudonymous, not anonymous.
5. Necessary trial accounting is minimal and content-free, and continues independently of optional diagnostics. It must not disclose the prompt, transcript, profile identifier, or confidential status to prove a useful session.
6. A public download click does not prove a completed transfer, installation, or named person. Keep these metrics and their coverage limits distinct; no fingerprinting is introduced to close the gap.
7. Prompt synchronization is user-content processing and remains a separate candidate design. Analytics consent never authorizes uploading profile instructions.

## Alternatives rejected

- **Use optional events as the access ledger:** opt-out and dropped delivery would break accounting.
- **Mandatory desktop analytics for everyone:** unnecessary to enforce access and contradicts the chosen diagnostic posture.
- **Installation-only data for every purpose:** cannot answer account activation and cross-device account questions the owner asks. Still appropriate where account identity is unnecessary or consent absent.
- **Capture everything and filter later:** could upload content/secrets before exclusion; explicit allowlists and sanitization precede transport.
- **Merge #45 unchanged:** omits web/account events and targets outdated composition and identity assumptions.

## Consequences

Implementation needs separate operational and optional payload contracts, identity plumbing, deletion/retention configuration, restricted owner reporting and end-to-end delivery tests. Public Privacy currently says no analytics/no telemetry; it must change with real collection. A consent-biased sample cannot be presented as all users. JS diagnostic sinks do not cover every native crash.

## Non-goals

Selecting retention periods or processor region without review; a new mandatory analytics dependency for access; raw log upload; hardware fingerprinting; content traces; crash minidumps; a new admin app; profile sync; changing telemetry default to on.

## Reopen condition

Revisit identity scope if account-linked events provide no actionable value, if consent coverage prevents the required reliability analysis, or if a materially different support workflow needs new data. Any added content or native crash data requires its own explicit review.

ADR-0013's listed reopen conditions are feature flags, deadline evidence and support-log friction. None is asserted here. The owner has added a new account-level product-measurement requirement; this amendment records that new reason while preserving the existing privacy constraints.

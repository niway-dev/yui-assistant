# ADR 0086 — Publish the repository as source-available under PolyForm Noncommercial 1.0.0

- **Status:** accepted (2026-10-27, owner decision). The license files are added by the PR that
  introduces this ADR; changing the repository's visibility is a separate, manual step by the
  owner and is not done by this change.
- **Date:** 2026-10-27
- **Supersedes in part:** the "proprietary, all rights reserved" licence paragraph of
  [ADR 0002](0002-clean-room-policy.md). The rest of ADR 0002 (the clean-room rules) stands.
- **Relates to:** [ADR 0005](0005-kaipu-reuse-approval.md) (Kaipu reuse),
  [ADR 0002](0002-clean-room-policy.md) rule 6 (provenance ledger),
  `docs/provenance-ledger.md`.

## Context

The repository has been private and "All Rights Reserved" since its first commit
(execution-plan decision N2). The owner, who is the sole author, will make it public with its
full git history, to let people read, run and learn from the code, while keeping the right to
sell Yui commercially: signed builds, license keys, commercial licenses and, later, a hosted
cloud.

Package licenses were inconsistent: the root and `overlay-core` said `UNLICENSED`, `domain` and
`application` said `ISC`, `web-ui` said `MIT`, and the other workspaces said nothing. The ISC
and MIT entries come from the owner's own `niway-dev/monorepo-template`, which this repository
was scaffolded from. The owner owns that template too, so replacing those entries is the
copyright holder's choice.

## Decision

1. The repository is published as **source-available** under the
   [PolyForm Noncommercial License 1.0.0](https://polyformproject.org/licenses/noncommercial/1.0.0/),
   using the official text unmodified in `LICENSE`. It is **not** "open source": the license is not
   OSI-approved and no document may call it that.
2. Credit on copying uses PolyForm's own **Required Notice** mechanism, the first line of
   `LICENSE`. There is no custom addendum.
3. Every `package.json` carries `"license": "PolyForm-Noncommercial-1.0.0"` (SPDX id).
4. Commercial use needs a separate license from the owner (`COMMERCIAL.md`).
5. The name Yui, the logo, the mascot and askyui.app are not licensed (`TRADEMARKS.md`). Forks
   must rename, change the app id `com.invisibleassistant.desktop` and the `yui://` protocol.
6. Outside pull requests are not accepted for now (`CONTRIBUTING.md`); issues are welcome and
   vulnerabilities go through GitHub private reporting (`SECURITY.md`).

## Alternatives rejected

- **Apache-2.0 or MIT.** Anyone, including a competitor, could fork and sell Yui. Rejected: it
  gives away the commercial right the owner wants to keep, and a permissive grant cannot be
  recalled for copies already released.
- **AGPL-3.0 with a commercial dual license** (as the owner does for Kaipu). A fork may still
  sell the product, provided it publishes its source. Rejected: for a desktop product whose
  revenue is signed builds and a hosted service, a source-publishing rival is still a rival.
- **FSL-1.1 (Functional Source License).** Rejected: each version converts to Apache-2.0 after
  two years, which is the permissive grant above on a delay.
- **A custom license, in the style of other source-available projects.** Rejected: the text
  would be unvetted. PolyForm is a published, lawyer-drafted set with a stable reference.

## Consequences

- The project is source-available, not open source. Marketing, README and docs say
  "source-available".
- Outside pull requests are not accepted, so the owner stays the only copyright holder and no
  contributor license agreement is needed yet. Accepting outside code later would reopen this
  (see below).
- The license binds only people who follow it. Revenue is expected to rely on what a license
  cannot copy: signed and notarized builds, license keys, the update feed and the hosted cloud.
- Code reused from Kaipu (`niway-dev/kaipu-record`, AGPL-3.0) is the owner's own copyright, so
  relicensing it here is the copyright holder's choice. Recorded in `docs/provenance-ledger.md`.
- The `ISC` and `MIT` entries came from `monorepo-template`, also the owner's, and were replaced.
  Third-party dependencies and downloaded model weights keep their own licenses (ledger).
- The pre-existing history is published with the repository. Test fixtures with a real-looking
  name and email, and absolute home paths in three audit and handoff documents, were replaced
  with generic values in the same change; they remain in git history.

### Open follow-up: end-user terms for the distributed app

PolyForm Noncommercial's "Personal Uses" and "Noncommercial Purposes" grants do not obviously
cover using the app in **paid work meetings**, which is a central use of Yui. The signed app that
the owner distributes therefore needs its own end-user terms (a license for the binary, separate
from the source license). This ADR does not write them. Until they exist, the position of a
user who runs the distributed app at work is not settled by this repository's license.

## Non-goals

- Open sourcing Yui, or granting any trademark right.
- Writing the end-user terms, a CLA, or the commercial license text.
- Changing the repository's GitHub visibility (a manual owner action).
- Rewriting git history.

## What would reopen this

- The owner decides to accept outside code (a CLA or a different license becomes necessary).
- A legal review finds PolyForm Noncommercial unsuitable for the distributed app, or the
  end-user-terms follow-up cannot be made consistent with it.
- Commercial licensing demand shows the noncommercial restriction blocks a use the owner wants
  to allow, or the product is deliberately opened (the default recommendation then is the
  alternative ranked in ADR 0002).

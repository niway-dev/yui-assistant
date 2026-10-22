# Audit brief — licensed access and measurement design

**Branch:** `design/licensed-access-and-measurement` · **Baseline HEAD:** `553d8a8` · **Generated:** 2026-10-21 · **Updated:** 2026-10-21 after the owner's second review (decisions table below)

**Checks:** `bun run verify` → exit 0 on the uncommitted working tree: lint/format, package builds, type checks, tests and generated answering reference passed. Desktop: 197 test files passed, 1 skipped; 2,413 tests passed, 2 skipped. Root scripts: 45 passed. Turbo test phase: 10 successful tasks, 8 cached. This establishes the existing-code baseline and document formatting, **not** the correctness or implementation of the proposed contracts. No clean committed checkout or live E2E was verified.

Documentation-specific validation: the temporary `check-yui-design.mjs` checker → exit 0; 13 new documents, 33 local links/anchors, 3 existing ADR bodies and 2 existing spec bodies preserved. `git diff --check` → exit 0. ADR listing recognizes both new records as unimplemented direction. Runtime output includes React `act(...)` warnings; they did not fail the checks and no runtime source was changed.

## Intent

Owner request, translated from Spanish (not a verbatim quotation): prepare a folder with a document per topic and a well-defined domain, capturing operator control over free use, a Local/BYOK license, five useful sessions regardless of duration, extra generosity for Local, minimal web/desktop measurement, possible cloud prompt portability, and prompts for Claude Design review followed by Claude execution.

The underlying goal is a useful trial that does not accidentally promise free access forever. Beyond literal capture: the agent proposed a shared trial pool, qualification alternatives, separate access grants, content-preserving expiry, delivery slices and failure scenarios. These additions are reviewable recommendations, not owner-approved mechanics.

## State

Nothing in this packet is committed at generation. It adds design documents and two ADRs, with status/amendment links in earlier records. No source code, public legal page, dependency, deployment or payment configuration changes. The existing live product is unchanged.

## What changed

Paths below are relative to `docs/specs/2026-10-21-licensed-access-and-measurement/` unless specified.

| File                                           | Consequential change and reason                                                                                      |
| ---------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| `README.md`                                    | Establishes owner intent, evidence status, open questions and reading route                                          |
| `01-domain.md`                                 | Separates account, conversation, grant, license, tier and analytics identity so implementations do not conflate them |
| `02-licensing-and-trial.md`                    | Replaces the free-forever premise and identifies the unapproved counting/offline contracts                           |
| `03-download-and-offer.md`                     | Public-download flow, prerequisite-labeled copy and early-access hypothesis                                          |
| `04-measurement-and-errors.md`                 | Separates operational accounting from optional analytics; identifies privacy and event/identity requirements         |
| `05-legal-alignment.md`                        | Maps policy changes to source; provides draft clauses rather than silently publishing them                           |
| `06-profile-portability.md`                    | Keeps prompt sync separate from telemetry and from full profile sync                                                 |
| `07-verification-and-delivery.md`              | Defines staged delivery and failure evidence rather than claiming green tests prove the design                       |
| `08-claude-design-prompt.md`                   | Requests adversarial offer/state review with settled constraints and open decisions visible                          |
| `09-claude-implementation-handoff.md`          | Gives gated execution instructions and prevents implementation from prototypes alone                                 |
| `docs/adr/0075-*.md`                           | Records owner-approved licensed-access direction without inventing prices or a counting trigger                      |
| `docs/adr/0076-*.md`                           | Records operational/optional boundary and minimal measurement direction; details remain proposed                     |
| `docs/adr/0013-*.md`, `0053-*.md`, `0070-*.md` | Status and dated amendments identify changed direction; decision bodies stay unchanged                               |
| Prior pricing/observability specs              | New status banners identify partial replacement; bodies stay as designed                                             |

Incidental changes: none intended beyond formatting.

## Decisions

| Decision                                      | Alternative / reason                                                       | Owner | State                    |
| --------------------------------------------- | -------------------------------------------------------------------------- | ----- | ------------------------ |
| License Local + BYOK                          | Free forever does not support the intended maintenance business            | User  | Settled direction        |
| Five useful sessions, no duration limit       | Minute/question limits rejected for Local/BYOK                             | User  | Settled direction        |
| Local extensions, not routine BYOK extensions | Generosity must not silently replenish BYOK                                | User  | Settled direction        |
| Minimal measurement, desktop initially off    | Mandatory behavior tracking is unnecessary for access                      | User  | Settled direction        |
| Shared pool                                   | Avoid provider resets and “five plus five” ambiguity                       | User  | Settled (second review)  |
| First AI result of an explicit user action    | Easy to explain; accepts transcription-only use; automatic digest excluded | User  | Settled (second review)  |
| Separate early-access grant until checkout    | No dead Subscribe button; delays price learning, accepted                  | User  | Settled (second review)  |
| Online trial at Start; signed offline paid    | Established pattern; validity, refresh and recovery still open             | User  | Settled; details open    |
| Content access after expiry                   | Avoid holding history hostage; needs a separate capability boundary        | User  | Settled (second review)  |
| Prompt-only explicit transfer first           | Full sync expands privacy/conflict scope                                   | Agent | Open, deferred candidate |

## Evidence and gaps

**Verified by source reads in this session:** plan selection is not payment (`packages/application/src/accounts/use-cases.ts`, `selectPlan`); old plan constants (`packages/domain/src/constants/index.ts`); limited current account schema; legal facts are null; terms/privacy currently describe no sales/no analytics/no telemetry; profile model contains more than a prompt; relevant ADRs and onboarding flow.

**Verified external reference in this session:** Kaipu cloud terms and Keygen offline-license pattern; hub legal guidance and desktop analytics retrieved through GitHub. Existing issue #183 still states the older free offer.

**Carried from preceding audit in this same conversation, not re-fetched for this documentation turn:** live English landing, #45 open/unmerged status and sink diff; desktop-v0.3.1 absent assets/signing failure. Refresh these before release decisions. Raycast and PostHog identity references were read then, not independently benchmarked. The earlier direct web run passed 18 files/163 tests; the full verify above additionally ran the workspace test graph with caching.

**Not established:** actual conversion or willingness to pay; native crash coverage; completed signed install; real OAuth/email journey; analytics project/consent configuration; billing eligibility clearance; final legal enforceability; offline and concurrency contracts. The packet labels these gaps rather than filling them with assumptions.

## Surfaced, not caused

- Existing public free labels and old price/day/question constants — implementation reconciliation is future work, not a defect introduced here.
- Old plan/feature docs contain stale shipped-versus-planned status — full historical documentation audit is out of scope; future shipping PRs reconcile touched surfaces.
- Release signing failure reported by previous audit — re-check and fix separately; this packet does not fix signing.
- Unconfirmed legal operator facts — owner confirmation is required; do not copy Kaipu facts silently.
- Hub local checkout missing — GitHub source was read instead; no environment repair is in scope.

## Where to attack

1. Does any proposal accidentally become “approved” through an ADR, draft clause or execution prompt?
2. Can shared metering, Local-only extensions, long-running sessions and alternate inference paths coexist without a hidden BYOK bypass or duration cutoff?
3. Is the necessary-accounting versus optional-analytics distinction accurate for confidential sessions and for user-facing privacy language?
4. Does early access undermine the intended paid offer or create a misleading trial counter?
5. Are offline restrictions, account switching and recovery specified far enough to stop unsafe implementation while not pretending the unknowns are solved?
6. Can prompt sync stay genuinely separate, including sensitive prompt text, local-only material and deletion?

These are starting points, not the boundary. Documentation formatting/link checks cannot answer them.

## Reference material

- [Packet entry point](../specs/2026-10-21-licensed-access-and-measurement/README.md)
- [Claude Design prompt](../specs/2026-10-21-licensed-access-and-measurement/08-claude-design-prompt.md)
- [Claude execution prompt](../specs/2026-10-21-licensed-access-and-measurement/09-claude-implementation-handoff.md)

## Dispatch prompt

```text
Audit /Users/cristiansotomayor/Documents/Workspace/Personal/invisible-assistant/docs/audits/licensed-access-and-measurement.md
in /Users/cristiansotomayor/Documents/Workspace/Personal/invisible-assistant.
If running on another machine, resolve the repository root and keep the relative
docs/audits/licensed-access-and-measurement.md path.

Find what is wrong with this design packet. The “where to attack” list is a
starting set, not the boundary. Separate contradictions, missing contracts and
unsupported claims from alternative preferences.

Do not reverse decisions marked user/settled; flag concrete consequences instead.
Items under “surfaced, not caused” are pre-existing, not defects of this patch.
Agent-owned proposals are intentionally open: critique them, but do not pretend
their implementation has been authorized.

Return severity-ranked findings with file, line, the concrete failure or mistaken
implementation each would cause, and a recommended correction. Do not restate
the packet. Do not write code, change public policies, or deploy anything.
```

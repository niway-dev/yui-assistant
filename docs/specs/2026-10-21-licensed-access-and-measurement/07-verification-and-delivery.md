# Verification and staged delivery

> Proposed execution order and acceptance evidence, not an implementation plan or a test report. Claude should create task-level working plans in `docs/plans/` only after resolving the applicable design gates.

## Baseline and honest limits

- The preceding audit fetched the live English landing and inspected source plus PR #45. It ran `bun run --cwd apps/web test`: exit 0, 18 files and 163 tests passed. This is a baseline, not proof of the designs in this folder.
- That audit found `desktop-v0.3.1` with no release assets and a Sign & notarize failure. Re-check before shipping; do not assume the incident is still current.
- This packet changes documentation only. Live OAuth, email delivery, signed installation, actual diagnostics delivery, billing and sync have not been verified by writing it.
- Existing test entry points: root `bun run verify`; API `test:integration` is separate from normal `test`; desktop `e2e/app.spec.ts` is a core release gate. Other desktop suites include capture, local reasoning, transcription replay and secure credential storage. A core gate is not every live journey.

## Delivery slices

| Slice                              | Outcome                                                      | Gate before implementation/shipping                                                                      |
| ---------------------------------- | ------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------- |
| A. Offer and download readiness    | Truthful CTA and pricing; public installer                   | Verified release artifact; early-access grant actually in place; all locale/copy/legal consistency       |
| B. Account/access domain           | Trial/grants/entitlements with no paid-status shortcut       | Resolve the open parts of L3, L4, L7 and L8; approve desktop import/API boundary, recovery and migration |
| C. Five-session experience         | Count useful sessions and enforce next-session access        | Concurrent-device and offline tests; no alternative inference bypass; honest purchase-unavailable state  |
| D. Operational and web measurement | Owner can inspect account outcomes and consenting web funnel | Field/identity contracts, retention/consent and restricted owner access                                  |
| E. Optional desktop diagnostics    | Sanitized live errors and milestones from opt-in users       | Adapt #45; prove no data before consent, withdrawal, confidentiality and identity-switch behavior        |
| F. Paid license                    | Verified recurring purchase activates access                 | Approved prices/terms, provider eligibility from ADR-0052, webhook and period tests                      |
| G. Prompt portability              | Only separately approved content transfer                    | Separate design/ADR and storage/conflict/deletion decisions                                              |

B–E can be planned as separate work once their boundaries are agreed. Analytics availability is never a dependency of authorization. Do not build all slices as a single large PR or treat this packet as authorization to deploy or charge users.

## Failure-oriented acceptance matrix

| Scenario                                                  | Expected evidence                                                                                                                    |
| --------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| Public download while signed out                          | Real supported installer delivered; CTA never forces login; click/request/install metrics remain distinct                            |
| First launch and sign-in                                  | Official signed app opens browser and receives its own session; cancellation/expired/reused callback recover without exposing tokens |
| Two accounts on one browser/Mac                           | No previous user's optional events, credentials or pending accounting attributed to the next user                                    |
| Failed setup or scripted practice                         | Zero trial consumption; only the first AI result of an explicit user action counts                                                   |
| Transcription-only session ended; automatic digest runs   | Zero trial consumption; the digest completes or fails without touching the ledger                                                    |
| Summary requested later for an uncounted session          | Exactly one unit consumed then; a repeat request, or a session already counted, consumes nothing                                     |
| Five useful sessions of varied duration                   | Exactly five units, one each, independent of answer count and duration; sixth new BYOK session needs paid access                     |
| Long fifth session                                        | No elapsed-time cutoff or mid-call paywall; UI explains next-session consequence                                                     |
| Two devices race for last unit                            | One authoritative allocation; deterministic other-device response; no double confirmation                                            |
| Crash/network loss between qualification and confirmation | Durable recovery retries same identity; no free reset, double spend or unsafe TTL release                                            |
| Local extension then switch to BYOK                       | BYOK path refused or separately authorized; all Ask/Explain/recap/digest paths covered                                               |
| New inference from History/screen-only surface            | Approved authorization boundary applied; no bypass by avoiding Start                                                                 |
| Logout/reinstall/plan select/tier changes                 | Base consumption unchanged; selected plan never treated as payment                                                                   |
| Offline/expired proof/server outage                       | Approved distinct reconnect/grace behavior; no false logout; active conversation protected                                           |
| Promotion reduction/cancellation                          | Effective-date and paid-period rules honored; local records remain readable/exportable if approved                                   |
| Forged redirect or reordered payment webhook              | No access from redirect; verified idempotent paid-period transition                                                                  |
| Optional telemetry off / withdrawn                        | No optional outbound events, including queued/retried events after withdrawal; access records still work                             |
| Confidential session or unknown confidentiality           | Optional diagnostic events suppressed, not delayed; no content or profile label in access ledger                                     |
| Canary secrets/content in an error                        | No canary in external event, logs intended for upload, URL, stack, or analytics properties                                           |
| Synthetic web/API/main/renderer error                     | Safe user state plus one correlated sanitized report with correct release; alert actually arrives                                    |
| Account deletion                                          | Actual first-party/analytics deletion and retention exceptions match policy; no claim based solely on UI                             |

## Checks and live proof

Implementation checks: run `bun run verify` from root, the relevant API integration suite using an isolated test database, relevant desktop component/integration/E2E suites, and documentation build when flow/feature pages change. Inspect scripts before running: do not target production or send paid provider traffic implicitly.

Live run sheet must record build SHA, release, environment, OS/architecture, test account, operation, expected/actual result, request/event IDs without secrets, and pass/fail/not-run. Use test accounts and synthetic content. Run signed install and macOS permissions on an actual supported Mac; inspect actual provider dashboards for diagnostics delivery. Use payment sandbox before any live charge.

Green unit tests do not establish screen-share invisibility, deep-link OS routing, notarization, email deliverability, remote consent behavior, or production analytics delivery. Keep “not verified live” until each is observed.

## Documentation updated by shipping PRs

Update matching `desktop/flow/` pages for observable controls/states; feature pages and `lastVerified` for changed paths/flows; terms/privacy and legal version when collection/access changes; relevant ADR Status/amendments and spec banners. Refresh stale account/release/answering status claims based on evidence in that PR. The old account gap plan should be reconciled or retired when its remaining work ships, not used as today's truth.

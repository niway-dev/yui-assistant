# Evidence and verdicts

## Overall verdict

**A working developer setup was demonstrated on this Mac. Production readiness,
real-conversation usability and approval of the new design are not established.**
The code is retained at the user's request, uncommitted. This document is an
evidence-based handoff, not an independent code review or an instruction to ship.

| Area                             | Verdict                        | Evidence and boundary                                                                                               |
| -------------------------------- | ------------------------------ | ------------------------------------------------------------------------------------------------------------------- |
| Local artifacts                  | PASS on this machine           | Both source-built engines and both selected models installed; model hashes verified                                 |
| Setup repeatability              | PASS for exercised paths       | Initial install, reuse of installed artifacts and `--rebuild` completed; not an exhaustive failure-injection matrix |
| Final binary dependencies        | PASS for inspected binaries    | `otool -L` showed only system libraries/frameworks; not a cross-machine compatibility test                          |
| Real transcription               | PASS with fixture              | Production Whisper adapter transcribed the synthetic WAV correctly                                                  |
| Local model inference            | PASS with simple input         | Production local streaming adapter returned a nonempty answer while Whisper remained loaded                         |
| Electron integration             | PASS in one real Ask           | Confidential profile, no Gemini key, normal app/preload/main/provider path, nonempty local answer                   |
| Confidential routing             | PASS within tested scenarios   | Managed-port unit test and real confidential E2E; this is not a comprehensive network audit                         |
| Cancellation/queue/cleanup       | PASS within automated coverage | Tests cover cancellation while loading/queued, early return, shutdown, retry; final smoke awaited child stop        |
| Repository gate                  | PASS                           | `bun run verify`, exit 0, final counts below                                                                        |
| Interactive usefulness           | NOT VERIFIED                   | No owner-reported live conversation; observed cold-start latency is material                                        |
| Answer quality and Spanish       | NOT VERIFIED                   | No benchmark, correctness grading or bilingual trial; `verified` denotes artifact measurement                       |
| Local Recap/digest live behavior | PARTIAL                        | Shared runtime is wired; no real multi-chunk Recap/digest run was exercised                                         |
| Stage 2 distribution             | NOT IMPLEMENTED                | No release workflow, R2 artifact, signed runtime catalog or install UI added                                        |
| Architecture acceptance          | PENDING OWNER REVIEW           | ADR-0014 was agent-authored during the scope misunderstanding                                                       |
| Commit/PR readiness              | NO VERDICT YET                 | No independent review or user request to commit; preserve the dirty tree                                            |

## Successful checks and exact scope

### Artifact checks and real inference

`bun run setup:local` completed and a later ordinary run reused installed binaries
and verified weights. `bun run setup:local --rebuild` completed with the final
OpenSSL-free binary. The setup targets the app's development data directory.

`bun run doctor:local --smoke` passed after the final rebuild:

- Whisper output: "The quick brown fox jumps over the lazy dog near the river."
- Phi output on that final run: "A brown fox leaps over a dog resting by a riverbank."
- Whisper remained loaded while the reasoning request ran. This proves simultaneous
  model residency for that request, not sustained concurrent transcription throughput.
- The smoke script awaited shutdown of both engines and removed its temporary records.

### Real Electron Ask

`bun run --cwd apps/desktop test:e2e:local` produced **1 passed** in approximately
29 seconds. It used temporary user data and symlinked artifact leaves, so child
records did not overwrite the real app's records. The confidential profile was
started with a Gemini reasoning preference and no cloud key; the policy selected
local reasoning and returned an answer to "What is two plus two?"

The observed answer began "Answer: Four" but was more verbose than the prompt
requested. The assertion checks nonempty output, not semantic accuracy or style.
The test confirmed the runtime record was removed after the answer; it did not
assert a separately reloaded persisted answer or a full network trace.

**Sequence qualification:** the successful local Electron E2E preceded the final
rebuild that disabled OpenSSL. The final standalone smoke above exercised the
rebuilt binary. Do not describe this as a second local Electron E2E on that binary.

`bunx playwright test e2e/app.spec.ts`, from `apps/desktop`, also produced
**1 passed** against the built app: empty temporary data directory, visible shell,
renderer Node isolation and real preload IPC round trip. No desktop installation
or packaged DMG was tested.

### Final repository gate

`bun run verify` exited 0 after the implementation and regression-test changes:

- Lint: **0 warnings, 0 errors**.
- Formatting: passed.
- Type-check: **11 successful tasks**.
- Workspace tests: **7 successful tasks**.
- Desktop: **121 passed test files, 1 skipped; 1057 passed tests, 2 skipped**.
- Overlay core: **35 passed test files, 470 passed tests**.

The skipped tests were not converted to passes. Test output also contained React
`act(...)` warnings; a passing exit status does not mean every test log was silent.
Subsequent formatting and `git diff --check` passed. Only handoff documents are
being added after this gate; there is no new implementation in the handoff pass.

## Failures encountered and how they were handled

| Observation                                                                              | Diagnosis / action                                                            | Result                                                                                                               |
| ---------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| `bun --tsconfig ...` could not launch the script                                         | Wrong Bun flag; trying the override flag then exposed a Bun directory warning | Final entrypoints use `bun run --cwd apps/desktop setup:local` and the existing desktop tsconfig alias configuration |
| First full-model curl command exceeded the tool timeout                                  | Download was incomplete, not checksum-verified                                | Resumed with curl, downloaded fully, then measured size/hash                                                         |
| llama b10865 attempted to fetch/build web assets and CMake failed while compressing them | Server target depends on UI provisioning by default                           | Disabled `LLAMA_BUILD_UI` and `LLAMA_USE_PREBUILT_UI`; server built successfully                                     |
| Static llama build still linked Homebrew OpenSSL                                         | Static project libraries do not imply every dependency is static              | Replaced obsolete curl toggle with `LLAMA_OPENSSL=OFF`, rebuilt, inspected dylibs                                    |
| Reasoning-provider test expected the old unavailable text                                | Runtime/setup message changed                                                 | Updated expectation and added managed confidential routing coverage                                                  |
| Two Settings tests assumed all models were unverified                                    | Phi was now measured/verified                                                 | Assert Phi enabled, Llama disabled, and the developer-setup instruction                                              |
| First local Electron Ask hit 20-second timeout                                           | Cold local loading/prompt processing outlived the cloud first-chunk budget    | Added local 90-second first-chunk budget, retained 120-second total, added deadline tests; local E2E passed          |

## Prioritized next-session review

These are **review questions, not instructions to edit code**. Record each as
PASS, CHANGE RECOMMENDED, BLOCKED or NOT VERIFIED, with a file reference and evidence.

1. **Request ownership and latency:** is cold-loading per request acceptable for
   this assistant? Compare the measured behavior with the interaction budget;
   separately assess recap chunk reloads and queueing behind digest work.
2. **Lifetime correctness:** review startup failure after process creation,
   record-write failures, abort timing, early iterator closure, child stop errors,
   shutdown while work is queued, and ownership of the single PID record.
3. **Deadline scope:** verify Ask/Explain/Recap receive the actual resolved mode.
   Review digest separately: the 90/120-second stream-wrapper policy does not
   establish a universal digest timeout. Check cancellation while waiting in queue.
4. **Context and quality:** determine whether the 8192-token context can serve
   real assembled prompts. A simple math Ask and a one-line transcript do not
   establish long-meeting behavior, Recap quality, Spanish quality or vision support.
5. **Setup recovery and reproducibility:** review incomplete/invalid partials,
   a stale lock, underlying mkdir errors presented as a lock conflict, concurrent
   standalone script calls, interrupted builds and unsupported-platform behavior.
6. **Catalog/availability contracts:** `verified` records known model bytes;
   runtime availability still checks file presence rather than hashing on each
   Ask. Verify source validation and model overrides remain consistent.
7. **Documentation honesty:** older files have historical "not implemented"
   comments. Distinguish historical progress entries from incorrect current API
   descriptions; do not mark distribution complete or owner approval inferred.

## What would constitute the next deliverable

A document with concrete findings, severity, file/line references, evidence,
recommended disposition and open owner decisions. Separate confirmed defects from
untested edge cases and design tradeoffs. Finish with a concise Spanish summary
and ask which recommendations the user wants implemented, if any.

The optional hands-on test remains: launch `bun run dev:desktop`, select local
reasoning and local Recap, confirm permissions, then use a real conversation.
Do not change the user's settings, start recording, or rerun installations just
to manufacture additional evidence during a documentation-only session.

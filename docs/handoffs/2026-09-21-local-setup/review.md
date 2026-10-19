# Review — retained local setup

**Date:** 2026-09-21. **Reviewer:** follow-up session (Claude Opus 5), read-only.
**Scope:** the 25 modified and 7 untracked files listed in [inventory.md](inventory.md),
plus the unchanged code they call into (digest, deadline wrapper, local adapter).

## Method and limits

- The live tree was checked before review: `main...origin/main`, HEAD `fdd7217`,
  the same 25 modified + 7 untracked files as the snapshot, plus `docs/handoffs/`.
  No other session's work was found.
- This review is **static**: source reading plus the evidence already recorded in
  [verdicts.md](verdicts.md). No build, test, installer, app launch or model run
  was executed in this session. Nothing outside this document was changed.
- "Confirmed" below means confirmed by reading the code path end to end. Where the
  runtime consequence depends on llama.cpp behavior that was not reproduced, the
  finding says so.

## Overall verdict

**KEEP AS A DEVELOPER SETUP; NOT COMMIT-READY AS IS.** The setup, the managed
runtime and the cancellation mechanics are sound for short, interactive text Asks
on this Mac, and the recorded evidence supports that. Two confirmed gaps affect
real use: the post-session **digest sends an unbounded transcript to an 8192-token
context with no deadline**, and **queue waiting consumes the local first-chunk
budget**. Both need an owner decision before the work is committed. Usability with
real conversations and all distribution concerns remain unproven.

| Area                        | Verdict                                                   | Basis                                                      |
| --------------------------- | --------------------------------------------------------- | ---------------------------------------------------------- |
| Setup and artifacts         | PASS (developer use); minor CHANGE RECOMMENDED            | Recorded runs; F5, F6                                      |
| Runtime lifecycle           | PASS; minor CHANGE RECOMMENDED                            | Code reading, unit tests, smoke; F4                        |
| Cancellation and queueing   | PASS for correctness; CHANGE RECOMMENDED                  | No overtaking, waiters release, early return reaps; F1, F2 |
| Deadlines                   | PASS for Ask/Explain/Recap; CHANGE RECOMMENDED for digest | Effective mode reaches the wrapper; digest has none (F1)   |
| Catalog and model selection | PASS; minor CHANGE RECOMMENDED                            | Phi measured and pinned; F7                                |
| Actual usability            | NOT VERIFIED                                              | One synthetic Ask; no live session; F3, U1–U4              |
| Distribution readiness      | NOT READY (by design)                                     | Stage 2 unimplemented; dev-only paths and copy             |
| Documentation honesty       | CHANGE RECOMMENDED                                        | F8                                                         |

## Confirmed findings

Severity reflects impact on the owner's stated goal (a usable fully local setup),
not on the cloud path.

### F1 — Local digest: unbounded prompt, no deadline, holds the shared queue — **High**

- **Where:** `packages/overlay-core/src/digest.ts:64-71` (`buildDigestTranscript`
  joins every speech event), `:152-159` (`sendToProvider` called with no signal and
  outside `runProviderStream`, so no first-chunk or overall deadline);
  `apps/desktop/src/main/reasoning/local-reasoning.ts:49` (context fixed at 8192);
  `apps/desktop/src/main/reasoning/local-provider.ts:60-67` (no `max_tokens`).
- **Evidence:** code reading. The digest's only cancellation on the local path is
  the subsystem's shutdown signal (`local-reasoning.ts:23`). The digest path was
  designed against Gemini's large context and predates this work; the new shared
  serial queue is what turns it into a blocking resource.
- **Consequence:**
  1. A session whose transcript exceeds the context cannot be digested locally.
     llama-server is expected to reject the prompt with an error (not reproduced
     here). Each attempt still pays a full model load. A confidential profile has
     no alternative: it forces local reasoning.
  2. While a digest runs, it owns the queue with no time bound. Session close fires
     the digest immediately (`session-manager.ts:362`), so an Ask made right after
     starting a new session waits behind it.
- **Recommendation (needs decision D2):** give the digest the same local deadline
  and a caller signal, and bound its input — for example by reusing Recap's
  existing chunking (`chunkTurns`, `RECAP_CHUNK_MAX_CHARS`) or truncating to a
  token budget. Add a regression test that an Ask queued behind a slow digest is
  not starved.

### F2 — Queue wait counts against the 90-second first-chunk budget — **Medium**

- **Where:** `local-reasoning.ts:36-39` (wait happens inside `sendToProvider`);
  `apps/desktop/src/main/ai/provider-stream.ts:96-113` (the first-chunk timer starts
  when the stream is created, before the queue is entered).
- **Evidence:** code reading. The ADR itself states the 90 seconds cover "queueing,
  cold loading and prompt evaluation".
- **Consequence:** an Ask queued behind another Ask, a Recap chunk or a digest
  reports "The model did not respond in time… switch models in Settings", which
  misdiagnoses contention as a slow model. Recap chunks are separate queue entries,
  so an Ask interleaves fairly between them, but a long single holder (F1) starves it.
- **Recommendation (needs decision D3):** either start the first-chunk timer after
  the queue grants the turn (with a separate, explicit queue budget), or surface a
  distinct "local model busy" state. Priority for interactive Asks over background
  digest is a further option.

### F3 — Model cold start on every request — **Medium (design tradeoff, not a defect)**

- **Where:** `local-reasoning.ts:43-51` and `:64-69` (start per request, stop in `finally`).
- **Evidence:** ADR-0014 states it. The first real Ask exceeded 20 seconds to the
  first chunk; the passing run took about 29 seconds including app start and
  teardown. No isolated load or first-token time was recorded.
- **Consequence:** every Ask and every Recap chunk pays the load. An N-chunk Recap
  loads the model N times.
- **Recommendation:** measure before changing anything. The subsystem already logs
  `local.ready` with `elapsedMs` (`local-reasoning.ts:53`). A few real Asks show
  whether the ADR's reopening condition (a bounded idle cache) is met. See D1.

### F4 — A child can leak if record bookkeeping fails after spawn — **Low**

- **Where:** `apps/desktop/src/main/reasoning/llama-process.ts:219-230`.
- **Evidence:** code reading. After `spawn` succeeds, `mkdir`, `psStartTime` and
  `writeFile` are awaited outside any cleanup. If one throws (disk full,
  permissions), the error propagates without `stop()`. If `writeFile` was the
  failure, no record exists, so startup orphan cleanup cannot find the process either.
- **Context:** the code predates this session, but the request-owned design now runs
  it on every request instead of rarely.
- **Recommendation:** wrap the post-spawn bookkeeping so a failure kills the child
  before rethrowing, and add one fault-injection test.

### F5 — Setup lock: stale after interruption, misleading on other errors — **Low**

- **Where:** `apps/desktop/scripts/local-setup.ts:121-127` and `:144-146`.
- **Evidence:** code reading. The lock is removed in `finally`. A Ctrl+C during a
  long build terminates the process by signal, and `finally` does not run, so the
  next run reports a lock conflict (not exercised). Any `mkdir(lock)` failure,
  including `EACCES`, is reported as "Setup lock exists".
- **Mitigation already present:** the message tells the user how to remove the lock.
- **Recommendation:** check the error code (`EEXIST`) before claiming a conflict.
  Optionally record the PID in the lock and treat a dead owner as stale.

### F6 — Engine sources are pinned by tag, not by commit — **Low**

- **Where:** `apps/desktop/scripts/setup-local-llama.sh:19`,
  `apps/desktop/scripts/setup-local-runtimes.sh:54`.
- **Evidence:** both clone `--branch <tag>`. The commit recorded in the provenance
  ledger is not checked after cloning. Model weights, by contrast, are pinned by
  revision and verified by SHA-256.
- **Recommendation:** after cloning, assert `git rev-parse HEAD` equals the
  recorded commit. This is cheap and closes a moved-tag supply-chain gap. It is
  unrelated to Stage 2 signing.

### F7 — Developer instruction in a product refusal message — **Low**

- **Where:** `apps/desktop/src/main/ai/reasoning-provider.ts:278-283`; the Settings
  copy in `packages/i18n/messages/{en,es}.json`.
- **Evidence:** the refusal tells the user to "Run bun run setup:local from the
  repository root". It also appears when a profile overrides to Llama 3.1: that
  model is unverified (`index.ts:260-262` checks the override's artifacts), and
  setup cannot install it.
- **Consequence:** acceptable for a developer build. It is wrong for any packaged
  build and misleading for an unverified override.
- **Recommendation:** distinguish "model not verified" from "artifacts missing".
  Gate or replace the repository instruction before any distribution work.

### F8 — Status lines overstate acceptance — **Low (documentation)**

- **Where:** `docs/adr/0014-request-owned-local-reasoning.md:3` ("implemented in this
  working tree"); [`docs/progress.md:6953`](https://github.com/csdev19/invisible-assistant/blob/f1b179aa46f89f0cd79d9130a8aebabaea537553/docs/progress.md#usable-local-setup--whisper-and-phi-35-reasoning) ("implemented and verified").
- **Evidence:** the global convention forbids presenting an architecture as
  accepted when it is not. ADR-0012 records owner acceptance explicitly. ADR-0014
  does not say that acceptance is pending, and the handoff states it is.
- **Recommendation:** set ADR-0014's status to "Proposed — implemented in an
  uncommitted working tree, pending owner review". Qualify "verified" in the
  [progress entry](https://github.com/csdev19/invisible-assistant/blob/f1b179aa46f89f0cd79d9130a8aebabaea537553/docs/progress.md#usable-local-setup--whisper-and-phi-35-reasoning) as "functionally verified on one developer machine".

## Working behavior (reviewed and credible)

- **Queue correctness** (`local-reasoning.ts:30-39`, `:64-69`): the tail chain means
  a cancelled waiter releases its slot without letting its successor overtake the
  current owner. The owner releases only after `server.stop()` resolves, so the
  single PID record (`runtimes/llama-server.json`) is never shared by two live
  children within one app instance. Unit tests cover this
  (`local-reasoning.test.ts:60`, `:89`, `:109`, `:131`).
- **Cancellation during load** (`llama-process.ts:253-257`): aborts are observed
  within about one poll interval plus a 1-second probe; the child is killed with
  SIGTERM, escalating to SIGKILL after 3 seconds.
- **Timeouts reach the child:** `withDeadlines` aborts `runController`, which is
  combined with the shutdown signal, so a deadline stops loading or streaming and
  reaps the process. `iterator.return()` in the wrapper's `finally`
  (`ask-deadlines.ts:125`) runs the port's `finally` on early exit.
- **Deadline mode is the effective one:** `reasoning-session.ts:101-127` returns the
  mode after confidential forcing. Ask, Explain and Recap pass it through
  (`ask-session.ts:382`, `:642`; `recap-session.ts:180`).
- **Quit** (`index.ts:797-806`): Ask and Recap are aborted, the digest is aborted
  through the shutdown signal, and `stop()` awaits the queue tail. It is bounded by
  the 3-second kill grace per child.
- **Confidential routing:** no new cloud fallback. The managed port is only reached
  through the existing gate.
- **Setup integrity:** weights are verified before rename; partial downloads resume
  and are rehashed; a mismatched installed file is never overwritten silently.
  Engine binaries are staged, smoke-started and checked for non-system dylibs
  (llama) before `mv`.

## Unverified concerns (not proven defects)

| ID  | Concern                                                                                                                                                                                                                                                            | Smallest useful verification                                                                                                                         |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| U1  | **Effective per-request context.** llama-server builds of this period may default to several parallel slots. Unless the KV cache is unified, each slot would get a fraction of `-c 8192`. The start arguments (`llama-process.ts:169-182`) set no `--parallel`.    | Start the installed server once with the app's arguments and read `n_ctx` per slot from `GET /props` or the startup log. It changes nothing on disk. |
| U2  | **Recap chunk fit.** `RECAP_CHUNK_MAX_CHARS` is 16,000 characters, plus the running summary and system prompt. With Phi's tokenizer on Spanish this may approach 8192 tokens and leave little room for output. If U1 shows a smaller slot, it would fail outright. | Tokenize one real 16,000-character Spanish chunk with the installed server's `/tokenize`.                                                            |
| U3  | **Interactive latency.** No isolated load or first-token measurement exists.                                                                                                                                                                                       | Owner uses `bun run dev:desktop` for a few real Asks; read `local.ready elapsedMs` from the log.                                                     |
| U4  | **Memory headroom** with Whisper large-v3-turbo, Phi and Electron during a long session on 24 GB.                                                                                                                                                                  | Observe Activity Monitor during the owner's first real session.                                                                                      |
| U5  | **Quit hang.** `stop()` has no overall timeout. It would hang only if a consumer suspended a provider iterator and neither resumed nor returned it. No such consumer was found.                                                                                    | None needed now. Revisit if a new consumer is added.                                                                                                 |
| U6  | **Answer quality and Spanish.** Only one arithmetic Ask and a one-line summary were observed.                                                                                                                                                                      | The owner's real conversation; no benchmark is proposed yet.                                                                                         |
| U7  | **Final binary in Electron.** The Electron E2E ran before the OpenSSL-free rebuild. The standalone smoke covered the rebuilt binary.                                                                                                                               | One run of `test:e2e:local`, if the owner wants that closure. It rebuilds `out/` only.                                                               |
| U8  | **Packaged path.** Setup targets the development `userData` (`desktop`). A packaged app's `userData` was not checked.                                                                                                                                              | Out of scope until distribution work starts.                                                                                                         |

None of these verifications were run in this session.

## Distribution readiness

**Not ready, and not claimed to be.** This work is a developer setup:

- engines are built on the user's machine and are unsigned and unnotarized;
- there is no runtime release catalog, R2 artifact or in-app installer;
- user-facing copy points at repository commands (F7);
- the packaged `userData` path is unexamined (U8).

The [merged spec](../../superpowers/specs/2026-09-16-runtime-binary-distribution-design.md)
and [plan](../../superpowers/plans/2026-09-16-runtime-binary-distribution.md) remain
the route to distribution. This setup's `setup-local-llama.sh` flags (static
libraries, embedded Metal, UI/OpenSSL off, dylib check) are a useful input to that
producer pipeline. They are not a substitute for it.

## Decisions for the owner

- **D1 — Runtime ownership.** Keep request-owned children until real latency is
  measured (recommended), or plan a bounded idle cache now.
- **D2 — Local digest (F1).** Choose one: bound the input by chunking or truncation
  and add a deadline and signal; disable automatic local digest for sessions over
  a size limit; or accept the failure mode and document it.
- **D3 — Queue semantics (F2).** Choose one: a separate queue budget, a "busy"
  signal, or Ask priority over background digest.
- **D4 — Context size.** Keep 8192 pending U1/U2, or raise it after a memory
  measurement with Whisper resident.
- **D5 — ADR-0014 acceptance (F8).** Accept, amend or reject each choice: request
  ownership, 8192 context, source-built engines, the 90-second local first chunk.
- **D6 — Commit strategy.** When wanted, split the work into reviewable units rather
  than one commit. A suggested split:
  1. setup scripts and doctor;
  2. catalog verification and provenance;
  3. the managed runtime port and composition;
  4. local deadlines;
  5. documentation.

## Proposed next step (nothing here is authorized yet)

1. Decide D5 and D2 first. They determine whether F1–F3 are fixed before or after
   a commit.
2. If you agree, run U1 and U2: one short server start plus `/props` and
   `/tokenize`. They are the cheapest checks with the highest information value,
   because a smaller-than-assumed slot would change D2 and D4.
3. Optionally, the hands-on session from [verdicts.md](verdicts.md) answers U3, U4
   and U6.

No application code, installed artifact, setting or Git state was changed by
this review.

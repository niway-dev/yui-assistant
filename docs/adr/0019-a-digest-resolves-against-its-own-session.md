# ADR 0019 — A digest resolves against the session it is summarising

- **Status:** accepted (2026-09-24, from the owner's report that "el sumarize"
  does not work); implemented on `feat/remembered-session-defaults`.
- **Date:** 2026-09-24
- **Amended by:** its own 2026-10-13 section below (a cancelled attempt is given back)

## Context

Every post-session summary this app had ever attempted had failed. Read off
disk, before any code was changed:

```
15 stored sessions
15 with digest.lastError = "No Gemini API key is configured yet — add one in Settings before asking."
 3 of those recorded reasoningMode: "local-llama" in their own session.json
```

That third line is the bug in one number. A session that ran entirely on this
machine, with a local model, still tried to summarise itself through a cloud
provider whose credential does not exist here.

`buildDigestProviderResolver` (`main/session/session-manager.ts`) resolved
against `getGlobalReasoningMode()` — `AppSettings.reasoningMode` — and had no
path to anything else.

That was not an oversight; it was a deliberate narrowing. An earlier defect
(N1) had the digest resolving against `getCurrentSession()`, so a digest for
session A ran with whatever session happened to be _live_ when it fired — a
manual retry during another call, or the `closeSession` → detached-digest
race. The fix removed `getCurrentSession` from the resolver's dependency type
entirely, so that mistake could not be re-written without a signature change.

The reasoning was right. The conclusion stopped one step short. Neither the
live session nor the global default is the correct source: **the right answer
is the digested session's own record**, which has been sitting in that
session's `session.json` since it started, written by `sessionSettingsFrom`
and never read back.

Compounding it, that global default was `"gemini"` on a machine with no key
(ADR-0018 §3), so the wrong source also happened to be the worst possible
value.

## Decision

**A digest resolves against the settings the digested session recorded.**

`DigestProviderResolver` becomes `(sessionId, profile) => Promise<…>`.
`sessionId` is a required first argument rather than an optional field on
`profile`, so **resolving a digest without naming which session it is for does
not type-check**. `readStoredSessionSettings(sessionsRoot, sessionId)` reads
that session's record through the same `readSessionMetadata` + `isSessionSettings`
validation `getCurrentSession()` already applies to the live session, and the
resolver uses:

```ts
sessionSettings?.reasoningMode ?? deps.getGlobalReasoningMode();
```

The global default remains the fallback, for a session recorded before the
field existed or one whose record no longer validates.

**N1 stays structurally unwritable.** The resolver's `deps` still has no
`getCurrentSession` to reach for, so there is no edit inside the function body
that reintroduces it. The id it reads is the one its caller passed, and
`runSessionDigest`'s only id is the session it was asked to digest.

**Recap is left alone.** `buildRecapProviderResolver` looks like the same
shape and is not the same bug: Recap is a manual, in-session action with its
own dedicated preference (`AppSettings.recapReasoningMode`, which already
defaults to local so a recap never spends cloud tokens unless asked). There is
no "recap's own recorded settings" — a recap is not a stored artifact with
frozen settings the way a session is. Resolving against the dedicated
preference is the design, not a stand-in for something it should have read.

**The History badge stops claiming work that is not happening.** A `pending`
digest carrying a `lastError` was showing "Summarizing…" while nothing ran;
it now reads as waiting to retry, and the recorded error is surfaced the same
way it already was for `failed` and `refused`.

## Alternatives rejected

- **Give the digest its own `digestReasoningMode` setting**, mirroring
  `recapReasoningMode`. One more preference to keep in sync, to answer a
  question the session already answered when it ran. A summary of a local
  session should be local because _the session was local_, not because a
  second setting happens to agree.
- **Fall back to the global whenever the local model is unavailable.** Turns a
  clear, actionable failure ("Run bun run setup:local") into a silent
  substitution that sends a local session's transcript to a cloud provider.
  Exactly the wrong direction for a confidentiality-sensitive app.
- **Pass the whole `SessionSummary` instead of an id.** Wider coupling for no
  gain; the id is what identifies the record, and the read is validated in one
  place.

## Consequences

- The 12 sessions already at `attempts: 3` are terminal and still show as
  failed. "Generate summary" resets them (`resetSessionDigestForRetry`) and
  the retry now resolves against each session's own recorded mode, so the
  three local ones can finally succeed on a machine with no Gemini key.
- A digest now does one extra small file read per run. It already reads that
  session's full event log.
- Sessions recorded before `SessionSettings` existed keep resolving against
  the global default — which ADR-0018 also changed, so they now resolve local.

## Non-goals

- Re-running digests automatically for the back catalogue. D24's rule stands:
  a session's digest is only ever attempted because its `session.json` says
  so, and sweeping the history would spend a model call per session unasked.
- A retry affordance for a `pending`-with-error digest. The badge now tells
  the truth about it; the button stays gated to terminal states.

**Both non-goals were taken up on 2026-10-07** (work-queue ticket #83, from
Linear NIW2-119), within D24's rules rather than against them. History offers
"Retry summary" for a `pending`-with-error digest: the retry goes through the
same `generateDigest` seam and spends one of the attempts D24 already allows
that session, so the count is not reset and a failure at the cap still goes
terminal. "Retry all failed summaries" re-digests every `failed` or
`pending`-with-error session, one after another, on an explicit click — still
never unasked, and never `refused`, which would refuse identically. See
[`docs/progress.md`](https://github.com/csdev19/invisible-assistant/blob/f1b179aa46f89f0cd79d9130a8aebabaea537553/docs/progress.md#history-can-retry-a-stuck-summary-one-or-all-2026-10-07), "History can retry a stuck summary, one or all".

## Amendment, 2026-10-13: a cancelled attempt is not a failed attempt

Owner decision, taken while merging the retry work (#99) with the answer-stream
stack (which made quitting the app abort an in-flight digest). D24 counts
_failed_ attempts, and quitting is not the digest failing. So when an attempt
ends because the caller aborted it (`ProviderCancelledError` with no deadline
having fired), `runSessionDigest` gives the attempt back: the mark returns to
exactly its pre-attempt state (status, `attempts`, `lastError`), never reaches
`failed`, and the next launch or a manual retry resumes it. A deadline
(`DIGEST_TIMEOUT_MESSAGE`) is a real failure and still counts. Quitting during
a bulk "Retry all" also stops the queue before it starts the next session.

Three guards keep that rule honest (same date). A retry or bulk run never
resets a digest that is already running: a genuine last attempt is marked
`{pending, attempts: 3}`, and resetting it would grant three extra attempts.
On launch, an at-cap `pending` mark with nothing running (a quit or crash
mid last attempt) is settled as `failed` ("interrupted before it finished"),
so History's Retry and Retry-all cover it instead of badging "Summarizing…"
for ever. And a provider resolver that throws is recorded as a failed attempt.

## What would reopen this

- A digest that should deliberately run somewhere other than where its session
  ran — for example a cheap local model for live answers and a stronger cloud
  one for the written summary. That is a real product idea, and it is the case
  where the dedicated setting this ADR rejected becomes the right answer.

## Amendment (2026-10-16): the 2026-10-13 amendment is in the code

Checked in `packages/overlay-core/src/digest.ts`. When an attempt fails with
`ProviderCancelledError` and no deadline fired (`timedOut === null`),
`refundCancelledAttempt` restores the pre-attempt mark. The deadline and
cancellation outcomes are distinct messages (`DIGEST_TIMEOUT_MESSAGE`,
`DIGEST_CANCELLED_MESSAGE`). The launch-time settlement and the bulk-retry guards
were not individually re-verified.

## Amendment (2026-10-21): the session carries its own confidential mark; a legacy record digests locally

Two gaps the review of PR #240 found in "resolves against the session it is summarising":

- Whether a session was confidential was not part of its record: the digest read the profile's
  flag at digest time. A profile un-marked after the call, or rewritten at the same slug, would
  have sent a transcript recorded as confidential to a cloud vendor on the next attempt (a
  `pending` mark after a crash, or a manual "Summarize"). `session:start` now records
  `confidential: true` on `session.json` when the profile is confidential, and the digest's gate
  reads that mark OR the profile's current flag.
- A session recorded before `answers` existed carries only a legacy `reasoningMode`. PR #240
  migrated it to the matching Own key vendor, so an old `gemini` session needed a Gemini key to
  summarise, where `main` had summarised it locally. Those sessions' Asks ran on this Mac (cloud
  answers were paused, ADR-0068), so the digest does the same: `digestAnswers` projects a legacy
  record to `LOCAL` on its recorded local model. A session recorded with `answers` keeps digesting
  on them, including a BYOK vendor.

## Amendment (2026-10-21, later the same day): the legacy-record rule above is gone with the shape

ADR-0069's migration from `reasoningMode` was retired before any user had it (see that ADR's
last amendment), so `digestAnswers` and the "a legacy record digests locally" rule no longer
exist. A session record without `answers` reads as having no settings and digests on the global
preferences. The session's own `confidential` mark stands.

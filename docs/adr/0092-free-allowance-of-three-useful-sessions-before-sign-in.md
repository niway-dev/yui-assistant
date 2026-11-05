# ADR 0092 — A free allowance of three useful sessions before sign-in

- **Status:** proposed (2026-11-05, owner decision in the design conversation; recorded by
  [`docs/specs/2026-11-05-free-allowance-before-sign-in-design.md`](../specs/2026-11-05-free-allowance-before-sign-in-design.md),
  backlog NIW2-658). **Not implemented**: `main` still shows the welcome and sign-in screen before
  the setup wizard. The experiment's review is due **2026-12-05** and is recorded here as an
  Amendment.
- **Date:** 2026-11-05
- **Supersedes in part:** [ADR-0054](0054-an-account-for-every-mode.md), its decision 1 ("sign-in
  is required for every mode and comes before the Answers step of onboarding") and its rejection
  of an anonymous device allowance. Its decisions 2–4 (what the account carries, the methods, the
  browser flow) stand.
- **Amends:** [ADR-0075](0075-software-license-and-five-useful-session-trial.md): for this
  pre-account allowance only, a client-only counter is kept and no online authorisation happens at
  Start. The five-session account trial, its online authorisation and everything else in ADR-0075
  are unchanged and still not built.
- **Relates to:** [ADR-0013](0013-observability-and-opt-in-telemetry.md) and
  [ADR-0076](0076-operational-access-records-and-optional-product-analytics.md) (what can be
  measured), [ADR-0059](0059-desktop-sign-in-uses-better-auth-electron.md) (the sign-in
  flow this reuses), [ADR-0073](0073-no-native-popups-in-the-renderer.md) (the gate is in-window).

## Context

ADR-0054 put the account before everything so that the Cloud trial could be tied to a person
from the first minute. Two things changed since. Cloud does not exist and the account trial is
not built, so the account protects nothing today: a signed-in person is on an unlimited
early-access grant (ADR-0075 decision 8). And the owner now sees the wall as the cost it was
predicted to be: a person has to create an account before seeing a single answer from Yui.
ADR-0054's own consequences asked for the sign-in drop-off to be measured; it never was, so this
is an owner-directed experiment, not evidence that ADR-0054's reopen condition was met. The
design says so and ships a measurement with a date.

## Decision

1. **A new install may spend three useful sessions with no account.** A session counts once, at
   the first delivered result of an explicit action (Ask, Explain, Recap, a requested summary),
   with ADR-0075 decision 2's exclusions: transcription alone, the practice call, readiness tests,
   failed or cancelled attempts and the automatic digest never count. The unit is the product's
   one definition of a useful session; minutes were rejected again for the reasons ADR-0075 gave.
2. **The setup wizard comes first, then Home.** Sign-in is reachable in Settings › Account at any
   time and is required only when the allowance is spent.
3. **Enforcement is one access policy in main**, applied to every path that reaches inference
   (Ask, Explain, Recap, requested summaries), never to `session:start`, never mid-session. A
   counted session may be continued after exhaustion. After exhaustion History, export, Settings,
   the wizard and transcription-only sessions keep working.
4. **The ledger is a local file**, `free-allowance.json` in `userData`, holding a schema version
   and the ids of counted sessions. It is outside `settings.json`, survives sign-out, setup replay
   and `reset:onboarding`, and reads as empty when corrupt. **Deleting it restores the allowance.**
   No fingerprint, Keychain copy or server record counters that.
5. **After sign-in, use is unlimited** under the early-access grant. The anonymous sessions are
   never reconciled with the future account trial; the offer is described as "three before an
   account, then five with it".
6. **The gate is an in-window, dismissible sign-in view** (ADR-0073), not a full-window screen.
   Until that view ships, exhaustion shows the existing welcome screen and the flow page says
   that decision 3's "History keeps working" is not yet true.
7. **Measurement ships with the feature, to the extent `main` can measure.** The desktop sign-in
   start carries `from=gate` or `from=settings` and the API records it. Desktop funnel events are
   a target contract that waits for ADR-0013's opt-in sink. The review on 2026-12-05 applies the
   decision rule in the spec (§6) and is recorded below.

## Alternatives rejected

- **Keep the wall and make sign-in faster.** Does not change the fact that nobody has seen Yui
  work before being asked for an account.
- **Meter by minutes (one hour, or three calls of twenty minutes).** Measures elapsed time, not
  value; needs timers; ends in a mid-call cutoff or a "four minutes left, cannot start" state.
  ADR-0075 already rejected it for the account trial.
- **Count at Start.** Simpler, but spends a unit on a permission failure, a wrong profile or an
  accidental Start, and contradicts the rule the product already has.
- **A server-registered anonymous install** (ADR-0054's concern about resets). Needs an identity
  for people who chose not to have one, and ADR-0075 decision 6 already accepts imperfect
  enforcement over invasive evidence.
- **Reconcile anonymous sessions into the account trial.** Unreliable across installs, and it
  would spend a trial on sessions the person cannot see in their account.
- **A/B test with a control cohort.** Not enough installs for the split to say anything; a
  before/after comparison on the same server metric is what the volume supports.

## Consequences

- People who never ask Yui anything can transcribe forever without an account. Accepted, as
  ADR-0075 accepts it for the account trial: they are not the people who convert.
- Deleting one file resets the allowance. Accepted; the allowance is a courtesy, the protection
  is the account trial when it exists.
- The welcome screen stops being the first screen; its full-window form survives only for the
  edge "exhausted and setup never completed" until the dismissible view ships, then for nothing.
- `ask-session.ts` gains a refusal outcome and a counting hook; `IPC_CHANNELS`/`DesktopApi` gain
  one field on the broadcast snapshot and one outcome kind, nothing else.
- Two numbers to explain in copy once the account trial exists ("3, then 5"). The copy ladder in
  the spec says what counts, in words that exclude transcription.
- The funnel inside the desktop stays unmeasured until the opt-in sink exists. The review will
  say "unknown" for it rather than guess.

## Non-goals

Building the account trial, grants or billing (ADR-0075, ADR-0052). Preventing resets. Cloud.
Changing sign-in methods. Telemetry beyond the one `from` column.

## Reopen when

- The review on 2026-12-05 (or four weeks after the shipping release, if later) applies the
  spec's decision rule: keep N=3, try N=2, or revert to account-first. Any of the three is an
  Amendment here, with the numbers.
- The account trial of ADR-0075 is built: then decide whether the allowance stays in front of it
  or the trial absorbs it.
- The reset proves to be used at a scale that matters (a signal, not a guess): then an
  install-level record becomes a decision, not a workaround.

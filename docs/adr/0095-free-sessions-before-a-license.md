# ADR 0095 — Free sessions before a license

- **Status:** accepted by the owner (2026-12-30). **Built, not deployed:** desktop (policy, ledger,
  main checks and screens) and server (claim endpoint and `trial` field) are in the code. The
  production table is not created and the two have not been run against each other. Over 8 the
  enforcement is `soft`; `hard` is built and tested and stays off.
- **Date:** 2026-12-30
- **Supersedes in part:** [ADR-0093](0093-the-account-is-optional.md), its decision 3 ("Nothing is
  counted or limited without an account. There is no local allowance.") and its rejection of a
  session limit. Its decision 2 (optional sign-in in Settings › Account) stands. Its decision 1
  stands for launching and for screens, and is narrowed for actions: after the 3 local sessions,
  asking Yui needs an account. ADR-0093's reopening condition is met by this owner decision.
- **Supersedes in part:** [ADR-0075](0075-software-license-and-five-useful-session-trial.md), its
  early-access rule (decision 8: early access spends no trial and shows no count) and its online
  trial authorization (decision 9), and narrows which requests count (decision 2: a summary requested
  from History no longer spends a session). Its one pool for Local and own keys (decision 2), no cut
  mid-session (decision 5), and content staying readable and exportable after the limit (decision 10) stand.
- **Relates to:** [ADR-0054](0054-an-account-for-every-mode.md) (its decision 1 was already
  superseded by ADR-0093), [ADR-0075](0075-software-license-and-five-useful-session-trial.md)
  (the license and useful-session trial).

## Context

ADR-0093 made the desktop account optional and counted nothing, leaving unlimited local use during
early access. The owner wants a free allowance before a license: three useful sessions per Mac
without an account, then five per account, spent locally first and in one total of eight. Nobody can
buy a license yet, so refusing after eight would have no exit.

## Decision

1. **3 useful sessions per Mac without an account, then 5 per account.**
2. **The local 3 are spent first, signed in or not:** signing in early never loses sessions; the
   total is always 8.
3. **A useful session is one that delivered an answer, an explanation or a live recap the person
   asked for.** The same rule applies to Local and own keys. A summary requested from History is
   refused once the sessions are spent, like any other request, but never spends one. This narrows
   ADR-0075's decision 2, which counted requested summaries.
4. **A counted session is never cut**, also after Continue (the promise already made in ADR-0075).
5. **Sessions started before this version never count and are never refused.** The ledger records
   `introducedAt` when it is first created; earlier sessions are exempt.
6. **Another account gets its own 5.** This is tolerated, never advertised in any copy.
7. **Offline and signed in: allow, queue the claim.** Nobody who did nothing wrong is blocked.
8. **A build with no web origin is never gated:** it cannot sign in, so a gate would have no exit.
9. **Only a random UUID per session reaches the server.** The session id holds the call's timestamp,
   so it must never be sent as the claim id.
10. **Existing `account_plan` rows are not licenses.** They can say `active` without any payment.
11. **After the 8: `soft` until a license can be bought.** Answers continue and a notice is shown.
    `hard` is built and tested and stays off. Nobody can pay today, so a block would have no exit.
12. **On the day licenses open, each account that spent sessions in early access gets its 5 back
    once.** Planned, built with billing.

The policy is `decideAccess({ sessionId, sessionStartedAt, ledger, account, canSignIn, hasLicense })`
in `packages/overlay-core/src/free-sessions.ts`, checking in order:

1. `canSignIn` is false: allow, charge nothing.
2. The session started before `introducedAt`: allow, charge nothing.
3. The session is in the ledger: allow, charge nothing.
4. `hasLicense`: allow, charge nothing.
5. Fewer than 3 local entries: allow, charge `local`.
6. Signed out: refuse `sign-in-required`.
7. Signed in, but the account id or its trial was never read: allow, charge the account if its id is
   known.
8. The union of the server's claim ids and this account's unsent claim ids is below 5: allow, charge
   the account.
9. `soft`: allow, charge nothing, mark `exhausted: true`; `hard`: refuse `trial-exhausted`.

`charge(ledger, target, sessionId, claimId)` does nothing when the session is already in the ledger.
Entries of other accounts or origins never count against an account. The ledger lives in
`<userData>/free-sessions.json`, main process only, written synchronously through a temp file and
rename like the account session store; it holds no email, name, title or token. A missing or corrupt
file starts empty at now and is written back; a failed write keeps the value in memory and logs.

## Alternatives rejected

- **No allowance at all (ADR-0093):** superseded by the owner's decision for a free entry allowance.
- **The five-session pool alone, or local-only sessions that vanish on sign-in:** local 3 plus 5
  keeps the total 8 whether the person signs in before or after the local 3.
- **`hard` now:** nobody can pay today, so refusing after eight would leave a person with no exit.

## Reopen when

- Licenses go on sale.
- People reset the local file often enough to matter.

## Amendment (2026-12-30)

Desktop main is wired (step 03). `FreeSessionsService` checks at the top of `runAsk` (Ask, Assist
me, Analyze screen, Explain), `runRecap`, and the manual History actions (generate, retry all,
summarize again, regenerate a call recap); it charges after a saved answer, an Explain `done`
with text, or a saved `recap` event, and never on failed, cancelled, empty or interrupted
attempts or on automatic digests and recaps. The account adapter keeps `user.id` and `trial` in
main, sends this account's unsent claims before reading `/api/v1/account`, and marks a claim sent
on a 200. `free-sessions:get` and `free-sessions:changed` expose counts and `next` without claim
ids, account ids or tokens.

Desktop screens are wired (step 04): Home's quiet count and one-time sign-in card after the third
local session (nothing without a web origin), the gate over the window whose Ask, recap, explanation
or History summary was refused with `sign-in-required` (reusing `SignInPanel` and closing on
sign-in without resending), the same refusal on refused rows and recaps chosen by `code`, the
closable soft-exhaustion notice once per launch and never during a call, the hard refusal with the
plans link, and local/account counts with what counts in Settings › Account.

Not built yet: the server claim endpoint is not built (step 02), so signed-in claims queue locally
and an account whose trial was never read is allowed with a claim queued. Tests fake the endpoint
and the screens were checked in the renderer tests and a seeded built app; nothing here was verified
against a deployed API, a real sign-in or a packaged run.

## Amendment (2026-12-30)

The server claim endpoint and the `trial` field, described above as not built, are now in the code.
Neither is deployed.

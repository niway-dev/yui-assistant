# Free allowance before sign-in — design

> **Status:** draft (design PR), Refs NIW2-658. Nothing below is on `main`: the desktop still
> shows the welcome and sign-in screen before the setup wizard (ADR-0054 decision 1), and no
> allowance, ledger or gate exists. Owner decisions recorded 2026-11-05 (see §9). Reviewed with
> GPT-6 Astra (low) on 2026-11-05; its objections are folded in (§10).

## Summary (one minute)

Today a new person meets the sign-in screen before they have seen a single answer from Yui. The
owner wants the order reversed: the setup wizard first, then Yui itself, with no account, for a
bounded **free allowance**; when it is spent, the app asks for an account before any new AI work.
The allowance is counted in the unit the product already defined for its account trial
(ADR-0075): a **useful session**, one that delivered at least one answer the person explicitly
asked for. Transcribing alone never spends it. The counter lives on the Mac, in its own JSON file;
deleting it resets the allowance, and that is accepted on purpose. Enforcement lives in main, at
the boundary of new AI work, never in the middle of a session. This is a **measured experiment**
with a review date, not a conviction: ADR-0054 asked for the sign-in drop-off to be measured and
it never was, so this design ships the measurement it can and names the part it cannot.

| #   | Decision                                                                                                                                                                                                                                                                                                                       | Why                                                                                                                                                                                           | ADR                                 |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------- |
| 1   | A new install gets a **free allowance of 3 useful sessions** with no account. A session counts once, at the first delivered result of an explicit action (Ask, Explain, Recap, a requested summary); transcription-only, practice, readiness checks, failed or cancelled attempts never count                                  | Same unit and rule as the account trial, so the product has one definition of "a session that was worth something"; minutes measure elapsed time, not value, and force a mid-call cutoff      | 0092 (new); reuses 0075 decision 2  |
| 2   | **Order on first launch: setup wizard → Home.** No account is needed to reach Home. Sign-in stays reachable in Settings › Account at any time and becomes required only when the allowance is spent                                                                                                                            | The wizard reads nothing from the account (Cloud is disabled); the person should see Yui work before being asked for anything                                                                 | 0092 (new); supersedes 0054 dec. 1  |
| 3   | The gate is **one access policy in main** that covers Start, Continue (`SessionManager.continueSession`) and requested History summaries. A session already counted may be continued after exhaustion. Nothing is ever cut mid-session                                                                                         | The renderer gate is cosmetic; `continueSession` and "Summarize again" reach inference without Start. ADR-0075 decision 5: restriction only at the boundary of new use                        | 0092 (new); reuses 0075 decision 5  |
| 4   | After exhaustion, with no account, these keep working: History, export, Settings, the wizard, and **transcription-only sessions** (a new session may start, but Ask/Explain/Recap are refused with the sign-in view). Nothing already stored is hidden                                                                         | Consistent with decision 1: if transcribing never spends the allowance, exhausting it cannot block transcribing. ADR-0075 decision 10: expiry blocks new licensed use, content stays readable | 0092 (new); reuses 0075 decision 10 |
| 5   | The gate is a **dismissible sign-in view** over the base app (sheet or panel), not the full-window welcome screen. The welcome screen stays only for a signed-out returning person whose allowance is spent and who has never completed setup                                                                                  | A full-window screen makes History, export and the wizard unreachable, which contradicts decision 4                                                                                           | 0092 (new)                          |
| 6   | Storage: `free-allowance.json` in `userData`, written by main with the atomic pattern of `settings-store.ts`, holding a schema version and the **ids of counted sessions**, not a bare integer. Outside `settings.json`, untouched by `reset:onboarding`, sign-out and setup replay                                            | Ids make retries, relaunches and Continue idempotent; a separate file keeps the allowance out of every existing reset path                                                                    | 0092 (new)                          |
| 7   | **Deleting the file resets the allowance.** No device fingerprint, no Keychain copy, no server registration of anonymous installs. A second Mac is a second allowance                                                                                                                                                          | ADR-0075 decision 6 accepts imperfect enforcement over invasive identity evidence; the owner accepts the reset explicitly. The protection comes later from the account trial                  | 0092 (new); reuses 0075 decision 6  |
| 8   | After sign-in: **unlimited, as today** (the early-access grant of ADR-0075 decision 8). The anonymous sessions are not reconciled with the future five-session account trial. The honest description of the future offer is "3 before an account, then 5 with it"                                                              | Anonymous sessions cannot be tied to an account reliably; pretending otherwise would spend a person's trial on sessions they cannot see                                                       | 0092 (new)                          |
| 9   | Copy ladder, in English with i18n keys: a quiet Home line while sessions remain; a one-time card after the last free session ends; the sign-in view at the next refused action. The word is **"conversations with Yui's answers"**, never "free conversations"                                                                 | "Free conversations" implies transcribing spends the allowance; the honest phrase says what counts                                                                                            | —                                   |
| 10  | **Measurement.** The server records desktop sign-ins started from the gate (`from=gate` on the desktop sign-in start) versus from Settings. The desktop funnel events (§6) are a target contract that ships only when the opt-in telemetry sink of ADR-0013 exists; until then the funnel is unmeasured and the review says so | No desktop telemetry exists on `main` (ADR-0013 default-off, PR #45 unmerged). Claiming a funnel this PR cannot emit would be a claim beyond the evidence                                     | reuses 0013, 0076                   |
| 11  | **Experiment terms** (§6): hypothesis, metrics, baseline window, review date **2026-12-05**, and the decision rule for keep / adjust N / revert                                                                                                                                                                                | Without a date and a rule the experiment never ends; ADR-0054's drop-off was never measured for exactly that reason                                                                           | 0092 (new)                          |
| 12  | Delivery in two PRs: **PR 1** access policy, ledger, gate order, copy, server `from` parameter and docs; **PR 2** the dismissible sign-in view replacing the welcome screen on exhaustion (until PR 2 lands, exhaustion shows the existing welcome screen, and decision 4's "History stays reachable" is not yet true)         | The policy and ledger are testable without UI; the sheet is the largest UI change and deserves its own review                                                                                 | —                                   |

### Open questions

1. **Telemetry.** Decision 10 ships only server-side counting. Should the opt-in desktop sink
   (ADR-0013 block B, the PostHog sink from PR #45) be revived as a third PR of this work, so the
   review on 2026-12-05 sees the funnel, or does the review run on sign-ins and web downloads
   only? Default: the review runs on what exists; reviving the sink is a separate ticket.
2. **N.** 3 is the owner's "3 plain calls". The review may move it to 2 or 5 (see §6 decision
   rule). The number is a constant in `packages/overlay-core` so the change is one line.
3. **"Set up later".** The wizard's escape sets `hasCompletedOnboarding` and skips to Home. The
   owner's "always through onboarding" is read as "the wizard is always the first screen", not as
   "the wizard must be finished". Default: the escape stays.
4. **BYOK.** A person with their own API key spends the same allowance. Default: yes; the allowance
   is Yui's, not the vendor's. The sign-in view's copy says BYOK charges are the vendor's.

### Out of scope

The five-session account trial, grants, reservations and the ledger of ADR-0075 (still not
built). Billing (ADR-0052). Reconciling anonymous sessions with an account. Device fingerprinting
or any anti-reset measure. The Cloud tier (does not exist). Changing sign-in methods (ADR-0054
decision 3, still unreconciled). Web onboarding or the landing's copy, except the one sentence
that describes the offer if the landing names it. A/B testing: every install gets the allowance;
the comparison is before/after, not between cohorts.

### Failures this must protect against

- A running session is interrupted, or an in-flight answer refused, because the allowance ran out
  mid-call.
- The same session is counted twice: on a retry of the same Ask, on Continue, on a relaunch that
  resumes a session, on a crash between "answer delivered" and "ledger written".
- A session is counted on a failed, cancelled or interrupted answer, on the onboarding practice
  call, on a readiness test, or on the automatic post-session digest.
- A transcription-only session spends the allowance.
- The renderer is the only gate: a bypass through the widget, the panel, Continue, History
  summaries or a direct IPC call reaches inference after exhaustion.
- `reset:onboarding`, setup replay, sign-out or a settings migration resets the allowance by
  accident; or, the other way, a corrupt `free-allowance.json` locks a person out (a corrupt or
  unreadable file reads as "nothing counted", and is rewritten on the next count, never deleted).
- A person who signed in and then signed out gets a fresh allowance (the ledger is not tied to
  sign-in, so it persists; counted ids stay counted).
- The sign-in view hides History, export or Settings, or appears while hidden from screen share
  in a way the share can see (it is in-window, ADR-0073; no OS dialog).
- Copy promises "free" without the early-access qualifier (ADR-0075 decision 8).
- The experiment ends without a date: the review never happens.

### Acceptance criteria

- [ ] A fresh install (no `settings.json`, no `free-allowance.json`) shows the setup wizard first,
      then Home, with no sign-in screen and no account.
- [ ] Home shows "3 conversations with Yui's answers before an account · 3 left" (exact copy in
      §5) and the number drops only after a session's first delivered answer.
- [ ] A session with transcription only, closed without an answer, leaves the count unchanged.
- [ ] An Ask that fails, is cancelled or is interrupted before any text leaves the count unchanged;
      the first delivered answer of that session counts it; further answers in that session do not.
- [ ] The practice call in the wizard, the key/model readiness tests and the automatic post-session
      digest never change the count (unit tests on the policy).
- [ ] With 3 counted ids in the ledger and no account: Start opens a session but its first Ask,
      Explain and Recap are refused with the sign-in view; "Summarize again" and "Summarize
      missing" in History are refused the same way; Continue on a counted session still allows
      answers.
- [ ] A direct `session:start`/`ask:*` IPC call after exhaustion is refused by main with a typed
      reason, with no renderer involved (test on the policy in main).
- [ ] `bun run reset:onboarding`, "Run setup again", "Sign out" and a settings-store migration
      leave `free-allowance.json` unchanged.
- [ ] Deleting `free-allowance.json` with the app quit restores 3 (documented; one test).
- [ ] A corrupt `free-allowance.json` reads as empty and is rewritten on the next count.
- [ ] Signing in from the sign-in view opens askyui.app with `from=gate`; from Settings with
      `from=settings`; the API records which (one row per desktop code exchange).
- [ ] After sign-in the count is no longer shown and nothing is refused.
- [ ] The sign-in view is drawn inside the base window (no `dialog.showMessageBox`, no OS popup),
      and History, Settings and export stay reachable behind or beside it (PR 2).
- [ ] `apps/documentation` flow pages `onboarding.mdx`, `home.mdx`, `settings.mdx` and the feature
      doc `account-and-sign-in.mdx` describe the new order and the allowance; ADR-0054 and
      ADR-0075 Status lines point at ADR 0092.
- [ ] `bun run verify` and `cd apps/desktop && bunx vitest run` pass.

## 1. Terms

These words are used in the code, the copy, the docs and the review. One meaning each.

| Term                  | Meaning                                                                                                                                                                                                           |
| --------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Free allowance**    | The 3 useful sessions a new install may spend without an account. Constant `FREE_ALLOWANCE_SESSIONS = 3` in `packages/overlay-core`.                                                                              |
| **Useful session**    | A session in which Yui delivered the first result of an explicit action: Ask (Assist me, Analyze screen included), Explain, Recap, or a summary requested from History. ADR-0075 decision 2, word for word.       |
| **Counted**           | The session's id is in the ledger. Counting happens once, at the moment the first result is delivered to the renderer, before any remote work.                                                                    |
| **Ledger**            | `free-allowance.json`: `{ "version": 1, "counted": ["<sessionId>", …] }`. Written atomically by main. Never holds content, timestamps of calls, or anything but ids.                                              |
| **Spent / exhausted** | `counted.length >= FREE_ALLOWANCE_SESSIONS` and no account signed in.                                                                                                                                             |
| **Licensed action**   | Any action that reaches inference: Ask, Explain, Recap, requested summary, and the first answer of a session. Transcription, screenshots without Analyze, Checklist edits and the practice call are not licensed. |
| **Access policy**     | The one function in main that answers "may this licensed action run?" from (signed-in?, ledger, session id). Pure, in `packages/overlay-core`; main calls it.                                                     |
| **Gate**              | What the person sees when the policy refuses: the dismissible sign-in view (PR 2) or, until then, the welcome screen.                                                                                             |
| **Early access**      | ADR-0075 decision 8: the period in which a signed-in account has unlimited use and no charge exists. Every mention of "free" in this feature carries "during early access".                                       |
| **Review**            | The dated check of the experiment metrics (§6), 2026-12-05, recorded as an Amendment on ADR 0092.                                                                                                                 |

## 2. The flow

**First launch.** `MainSurface` goes `loading → setup → home`. The welcome screen is no longer in
the first-run path. The first run stays visible to screen capture through the wizard, as today
(ADR-0066 amendment 2026-11-05); nothing about that changes.

**Home, allowance remaining.** Below the Start area, a quiet line (§5 copy A). Start, Quick call,
Start solo behave as today. The line is the only visible difference.

**During a session.** No counter, no warning, nothing new in the rail, widget or panel. The first
delivered answer counts the session silently. ADR-0075 forbids any mid-session pressure and this
design keeps that.

**After the last free session ends.** When the session that spent the third unit closes, Home
shows a one-time card (§5 copy B) with "Create account" and "Not now". "Not now" dismisses it for
good; the Home line (copy A) then reads "0 left".

**Exhausted, no account.** Start still opens a session (transcription works). The first licensed
action in it, or Summarize again / Summarize missing in History, is refused by main; the renderer
shows the gate (§5 copy C). Continue on a counted session is allowed in full.

**Sign-in.** From the gate or from Settings › Account, the existing browser flow (ADR-0059) with
`from=gate|settings`. On success the count disappears from Home and nothing is refused.

**Returning, signed out.** A person who signs out keeps their ledger. If sessions remain, Home as
before; if spent, the gate on the next licensed action. The full-window welcome screen is shown
only when setup was never completed and the allowance is spent (an edge the owner reaches only by
`reset:onboarding` after exhaustion).

**Replay of setup.** Unchanged: "Run setup again" opens the wizard over Home. It never touches the
ledger.

## 3. The access policy (main)

```ts
// packages/overlay-core/src/free-allowance.ts (pure)
type AllowanceLedger = { version: 1; counted: string[] };
type AccessDecision = { allowed: true } | { allowed: false; reason: "allowance-spent" };

decideLicensedAccess(input: {
  signedIn: boolean;
  ledger: AllowanceLedger;
  sessionId: string | null;   // null for History summaries of a stored session: pass that session's id
}): AccessDecision
// allowed when signedIn, or sessionId is already counted, or counted.length < FREE_ALLOWANCE_SESSIONS

countUsefulSession(ledger, sessionId): AllowanceLedger   // idempotent: returns the same ledger if present
readLedger(json: unknown): AllowanceLedger               // anything invalid → { version: 1, counted: [] }
```

Main wires it in three places, all already existing choke points:

1. **Ask / Explain / Recap** — `ask-session.ts`, before the provider is called: `decideLicensedAccess`
   with the live session's id. A refusal becomes an `AskOutcome` of a new kind `refused-allowance`
   (sibling of the existing `interrupted`), which the renderer maps to the gate. No text is streamed.
2. **Requested summaries** — `SessionManager.generateDigest` when the request is explicit (History's
   "Summarize again" / "Summarize missing"). The automatic digest in `closeSession` →
   `runDigestDetached` is **never** policed and never counts (ADR-0075).
3. **Counting** — where the first result of an explicit action is delivered to the renderer (the
   `answered`/completed outcome in `ask-session.ts`, and the digest-finished path for a requested
   summary). `countUsefulSession` is applied and the ledger written **before** anything else
   continues, so a crash after delivery still has the id on disk (ADR-0075 decision 3's "persist
   the local milestone before attempting remote delivery", applied locally).

`session:start` is not policed (decision 4). `continueSession` is not policed either: it reopens a
stored session, and that session is either counted (allowed) or not yet counted (its first answer
will be, or refused if spent). Both cases fall out of rule 1 with no special code.

The renderer reads the count through one new field on the existing settings/account snapshot
broadcast, `freeAllowance: { sessionsLeft: number } | null` (`null` once signed in), so Home and
the card need no new channel. The `IPC_CHANNELS`/`DesktopApi` contract gains nothing but that
field and the new outcome kind.

## 4. Storage

`<userData>/free-allowance.json`, the atomic write of `settings-store.ts` (temp file + rename).
Read once at startup into main's memory; written on every count. Rules:

- Not in `settings.json`: the settings sanitizer, migrations, `reset:onboarding` and the wizard's
  "Save as my default" never see it.
- Not cleared on sign-out (`session-store.ts` clears the account session only).
- Corrupt, missing, or a future version → read as empty; rewritten as version 1 on the next count.
  Never deleted by the app.
- Documented in `desktop/settings-and-memory.mdx` under the files the app keeps, with the one
  sentence: "Deleting it restores the allowance; Yui does not try to prevent that."

## 5. Copy (English source; i18n keys under `freeAllowance.*`)

| Key | Where                                     | Text                                                                                                                                                                                                                                                  |
| --- | ----------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A   | Home, under Start, while not signed in    | **3 conversations with Yui's answers before an account · {n} left.** Transcribing never counts. Free during early access.                                                                                                                             |
| B   | Home card, once, after the 3rd closes     | **That was your third conversation with Yui's answers.** Create a free account to keep asking. Transcribing, History and your notes keep working without one. Free during early access. [Create account] [Not now]                                    |
| C   | The gate, on a refused licensed action    | **Create an account to keep asking.** You used the 3 conversations this Mac gets before an account. Everything else still works. Signing in opens askyui.app in your browser; it takes a minute. Free during early access. [Create account] [Not now] |
| D   | Settings › Account, not signed in         | **Not signed in.** {n} of 3 conversations with Yui's answers left before an account. [Sign in]                                                                                                                                                        |
| E   | BYOK line under C and D when a key is set | Your own API key's charges are billed by its vendor, not by Yui.                                                                                                                                                                                      |

"Create account" and "Sign in" both open the same browser flow; the label follows the state (no
account yet → Create account). Spanish copy is a translation of these, not a rewrite.

## 6. The experiment

**Hypothesis.** Removing the sign-in wall raises the share of installs that reach a first useful
session, and the accounts created afterwards are at least as likely to keep using Yui as the
accounts created at the wall.

**What can be measured on `main` today.** The server sees every desktop code exchange
(`/auth/desktop` → the API's desktop session endpoint). The web sees downloads. Nothing in the
desktop reports anything (ADR-0013 default-off; no sink is built).

**Metrics, in two tiers.**

| Tier               | Metric                                                                                         | Source                                                  | Exists           |
| ------------------ | ---------------------------------------------------------------------------------------------- | ------------------------------------------------------- | ---------------- |
| Server (this PR)   | Desktop sign-ins per week, split by `from=gate` / `from=settings`                              | API: one column on the desktop sign-in record           | Column is new    |
| Server (this PR)   | Sign-ins per download (web download clicks ÷ desktop sign-ins), before and after the release   | Web analytics (if enabled) + the column above           | Web side unclear |
| Server (this PR)   | Accounts with a second desktop sign-in or session refresh 7+ days after the first              | API session table                                       | Derivable        |
| Desktop (deferred) | Installs reaching wizard done; reaching first useful session; reaching gate; sign-in from gate | Opt-in telemetry sink, ADR-0013 block B — **not built** | No               |

**Baseline.** The four weeks before the release that ships PR 1, from the API's desktop sign-in
records (count only; no `from` split exists for them).

**Review date.** 2026-12-05, four weeks after the design PR, assuming PR 1 ships within one week.
If it ships later, the review moves to four weeks after the release and the ADR Amendment says so.

**Decision rule at the review.**

- Desktop sign-ins per week did not fall below the baseline, and at least a third of them come
  from the gate → keep N=3.
- Sign-ins fell by more than half, and most remaining ones come from Settings → the allowance is
  too generous or the gate copy fails; try N=2 for four more weeks before reverting.
- Sign-ins rose but 7-day return did not → the gate converts without retention; keep, and move the
  question to the account trial.
- No data because the column was not deployed or fewer than 20 sign-ins happened → extend four
  weeks; do not decide on noise.

**Recorded where.** An `## Amendment (2026-12-05)` on ADR 0092 with the numbers and the decision.
The spec's status banner gets the outcome in one line.

## 7. Docs this changes (same PR as the code)

| Page                               | Change                                                                                        |
| ---------------------------------- | --------------------------------------------------------------------------------------------- |
| `desktop/flow/onboarding.mdx`      | First run is wizard → Home; the welcome screen section moves to "exhausted, setup never done" |
| `desktop/flow/home.mdx`            | Copy A and card B; what Start does when exhausted                                             |
| `desktop/flow/settings.mdx`        | Settings › Account signed-out state (copy D), `from=settings`                                 |
| `desktop/settings-and-memory.mdx`  | `free-allowance.json` among the files the app keeps                                           |
| `features/account-and-sign-in.mdx` | Rewritten: when sign-in is asked, the `from` parameter, the API column; `lastVerified`        |
| ADR-0054, ADR-0075                 | Status lines point at ADR 0092 (done in this design PR, marked "proposed, not built")         |
| This spec                          | Status banner per PR, then the review outcome                                                 |

## 8. Delivery

- **PR 1 — `feat(desktop): free allowance before sign-in`.** `packages/overlay-core`
  `free-allowance.ts` with tests; main ledger store and policy wiring (§3); `MainSurface` order;
  Home line and card; Settings › Account signed-out state; the `from` parameter end to end with
  the API column; docs of §7. Exhaustion shows the existing welcome screen with copy C (full
  window; decision 4's "History reachable" is explicitly not met yet and the flow page says so).
- **PR 2 — `feat(desktop): dismissible sign-in view`.** The in-window sheet replacing the welcome
  screen for exhaustion; History/Settings/export reachable; the welcome screen kept only for the
  never-set-up edge. Closes decision 4 and 5.
- **Separate ticket, optional —** revive the opt-in desktop telemetry sink (ADR-0013 block B) so the
  deferred tier of §6 can be measured. Not part of NIW2-658.

One Linear sub-issue per PR under NIW2-658, with the acceptance criteria copied.

## 9. Owner answers (2026-11-05)

Asked in the design conversation; the owner answered "armemos el spec" and took the defaults:

1. N = 3.
2. "Set up later" stays; "always through onboarding" means the wizard is always first.
3. Transcription-only stays free after exhaustion.
4. The gate is dismissible (PR 2).
5. BYOK spends the same allowance.
6. Telemetry: none exists on desktop; measurement is server-side for now (decision 10).

Owner's framing, kept as the design's: "pongamos mensajes primero que usen, luego que quieran
ayudarme a registrarse" (copy ladder A → B → C) and "podrían borrar la BD pero solo para no
registrarte? jajaja" (decision 7).

## 10. Review notes (GPT-6 Astra, low, 2026-11-05)

Accepted and folded in: count at first delivered result, not at Start (decision 1); the policy
must cover Continue and History summaries, with ids persisted (decisions 3, 6); the full-window
gate contradicts "History stays reachable" (decision 5, PR 2); exhaustion must not block
transcription-only sessions (decision 4); a scalar counter double-charges (decision 6); sign-out
and onboarding resets must not touch the ledger (§4); ADR-0075 decision 6 does not by itself
authorise a client-only counter, so ADR 0092 overrides the spec's prohibition explicitly; "free
conversations" is misleading copy (§5); three events are not a funnel, and the request is an
owner-directed experiment, not evidence that ADR-0054's reopen condition was met (§6, ADR 0092).

Not taken: offline sign-in guidance in the gate (the gate already says it opens the browser; a
person offline sees the existing `offline` failure from ADR-0059's flow).

## 11. Sources

- ADR-0054, ADR-0075 and `docs/specs/2026-10-21-licensed-access-and-measurement/02-licensing-and-trial.md`
  (the unit, the counting rule, the no-cutoff rule).
- ADR-0013, ADR-0076, `…/04-measurement-and-errors.md` (what telemetry exists: none on desktop).
- Prior art, none rigorous for desktop: a practitioner's experiment on a prosumer desktop tool
  (sign-up before download inflated accounts, not activation):
  <https://sandydiao.substack.com/p/how-the-ai-growth-funnel-is-changing/comments>; Duolingo's
  delayed sign-up (+20 % DAU, mobile): <https://taplytics.com/blog/duolingo-ab-test-onboarding>;
  "To wall or not to wall": <https://medium.com/@GGVCapital/to-wall-or-not-to-wall-the-user-sign-up-question-3caa2a729adc>.

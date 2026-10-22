# Yui pricing and Polar billing — design

> **Direction partially superseded (2026-10-21):** [Licensed access and measurement](2026-10-21-licensed-access-and-measurement/README.md) and ADR-0075 replace free Local/BYOK and their unconditional fallback with a software license and five-useful-session trial. ADR-0070 separately replaces Cloud questions with proposed credits. The new software access is not implemented; no new price is approved. The body below remains the original design, not current implementation status.

> **Partly shipped (2026-10-18).** The public Home shows these prices (marked "not on sale yet") and
> opens the use cases on Meetings (decision 12; Polar eligibility action 1). The website domain is
> now askyui.app, so `yui.app` below reads `askyui.app`. Billing, the gateway and sign-in methods are
> still not built.

**Status:** design, not implemented (2026-10-18). No product exists in Polar, no checkout, no
gateway and no real account adapter on `main`. Backlog: csdev19/invisible-assistant#183.
Supersedes the pricing sections of the business pages `local-cloud-byoc-and-free-trial.mdx`,
`billing-polar-and-question-balance.mdx` and `desktop-sign-in-and-entitlements.mdx`.

## Summary (one minute)

Yui launches with **one paid plan, Cloud, at USD 15/month or USD 144/year**, with a provisional
allowance of **500 questions a month**. **Local and BYOC are free.** Every new account gets a
**30-question Cloud trial without a card**, enforced by Yui's own gateway, counted from the first
real session. When questions run out Yui falls back to Local or BYOC and keeps working; a live
session is never cut. Polar is the merchant of record behind a `BillingProvider` port: it sells
the subscription and reports, by webhook, whether it is active. The **question balance lives in the
Yui Gateway**, which reserves a question before calling the model and confirms it when the answer
streams. **Every mode requires signing in** (Google, GitHub or a 6-digit email code) because the
account carries the plan and the one trial; in Local and BYOC nothing from a call reaches Yui's
servers. Charging is **blocked** until Polar confirms in writing that Yui is eligible and the
allowance is calibrated against two weeks of real answers.

| #   | Decision                                                                                                                          | Why                                                                                                      | ADR                                          |
| --- | --------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- | -------------------------------------------- |
| 1   | One paid plan: Cloud USD 15/month or USD 144/year, 500 questions/month (provisional)                                              | Covers a heavy user at the worst-case cost estimate; priced between Granola (USD 14) and Cluely (USD 20) | 0053 (new)                                   |
| 2   | Local and BYOC free; Pro (USD 39 one-time) deferred until Pro features exist                                                      | Nothing to sell as Pro yet; one paid offer for the first cohort                                          | 0053 (new)                                   |
| 3   | Trial: 30 Cloud questions, no card, one per account, counted from the first real session, enforced by the gateway                 | Polar's trial requires a card; a test at home should not spend the trial                                 | 0053 (new)                                   |
| 4   | A question counts when text started streaming; provider errors and cancels before the first token never count                     | The user pays for answers they saw, not for failures                                                     | 0053 (new)                                   |
| 5   | Exhaustion falls back to Local/BYOC; a live session is never cut, the limit applies when it ends                                  | Yui must never fail during a call                                                                        | 0053 (new)                                   |
| 6   | No cloud transcription in the MVP; Parakeet stays local                                                                           | Another provider, cost and failure mode for no launch value                                              | 0053 (new); reuses 0025                      |
| 7   | Polar is the merchant of record, behind a `BillingProvider` port                                                                  | Pays out to Peru without a foreign company; swappable later                                              | 0052 (new), supersedes part of 0046          |
| 8   | Webhooks are the source of truth for entitlements; the checkout success redirect only triggers `yui://billing/refresh`            | A redirect can be lost or forged; a signed webhook cannot                                                | 0052 (new)                                   |
| 9   | Polar products are fixed recurring prices, no metered/seat/unit pricing, with metadata `product`, `plan`, `interval`, `questions` | The balance is ours; Polar only needs to know a subscription is active                                   | 0052 (new)                                   |
| 10  | Sign-in is required for every mode, before the Answers step; Google, GitHub or a 6-digit email code, no magic link                | The trial and plan live on the account; one trial per account needs an account                           | 0054 (new), supersedes part of 0051 and 0046 |
| 11  | Checkout and subscription management only on the web (Polar checkout and customer portal)                                         | No payment surface in the app                                                                            | reuses 0051                                  |
| 12  | The landing opens on Meetings, not Interviews; Yui is positioned as a meeting and productivity assistant                          | Polar restricts "hiring or exam tools"; the default scenario is the first thing a reviewer sees          | —                                            |

## Open questions

1. **Separate Polar organization for Yui?** Options and recommendation in
   [Polar eligibility](#polar-eligibility-blocking). Decided after Polar's written answer.
2. **Does Niway qualify for Polar's Early Member rate** (4% + USD 0.40, organizations created before
   2026-05-27)? The owner checks. Until then every figure here assumes Starter.
3. **The real allowance.** 500 is provisional until the calibration in
   [Calibrating the allowance](#calibrating-the-allowance) runs.
4. **Is the Cloud model DeepSeek Flash?** The cost figures use it as the worst plausible cheap
   multimodal model; the managed-model benchmark (business page, Phase 1) picks the real one.
5. **Desktop token lifetime and per-Mac revocation** remain open from the business sign-in page.
6. **What bounds an overrun inside a live session?** The session is never cut, so a stuck client or
   an abusive script could spend without limit. Default until decided: the gateway alerts and logs
   sessions far above the allowance, and abuse handling is manual.

## Out of scope

- Creating anything in Polar (products, checkout links, webhooks) until the blockers clear.
- The Yui Gateway, the question ledger, the real `AccountService` adapter and the server endpoints:
  each is implementation planned after this design.
- Pro features and the Pro licence.
- A higher plan (USD 20–29). Added only when a real user exhausts 500 questions in a normal month.
- Seats, team plans, metered or usage-based billing, credit packs.
- Cloud transcription.
- Peruvian tax and invoicing obligations of the seller.

## Failures this must protect against

- A user is cut off, or Cloud stops answering, in the middle of a live call because the balance hit
  zero.
- A question is charged when the provider failed, or when the user cancelled before any text.
- A crashed request holds a reserved question forever.
- One person gets many trials by creating accounts, or the same account gets the trial twice.
- The app grants Cloud because the checkout success page loaded, without a paid subscription.
- A forged or replayed webhook activates a subscription.
- A webhook arrives twice or out of order and the account ends in the wrong state.
- `subscription.canceled` (cancel requested, still active until the period ends) is treated as the
  end of access.
- Local or BYOC sends any part of a call, a transcript or an API key to Yui's servers.
- An API key leaves the Keychain or is synced.
- The trial is spent before the user's first real session.
- A heavy user costs more in model calls than their plan pays after Polar's fees.

---

## Plans

| Plan  | Price                         | Answers run on      | Account  | Card |
| ----- | ----------------------------- | ------------------- | -------- | ---- |
| Local | Free                          | The Mac             | Required | No   |
| BYOC  | Free                          | The user's provider | Required | No   |
| Trial | Free, 30 Cloud questions once | Yui Cloud           | Required | No   |
| Cloud | USD 15/month or USD 144/year  | Yui Cloud           | Required | Yes  |

Annual is 20% off (USD 12/month equivalent) and pays one Polar fixed fee a year instead of twelve.

**Future, not in the launch:** a one-time **Pro licence** (last proposed at USD 39) for Local and
BYOC users, once features exist that justify it. A **higher Cloud plan** once real usage shows
users exhausting 500 questions.

### Superseded proposals

| Proposal                                 | Where                         | Why it is not the launch price                                        |
| ---------------------------------------- | ----------------------------- | --------------------------------------------------------------------- |
| USD 6 / 300 and USD 12 / 1,000 questions | 2026-10-18 conversation       | Loses money on heavy users; the fixed fee takes 15% of USD 6          |
| USD 10/month + Pro USD 39                | Business pages, Onboarding v2 | Thin margin (USD 8.85 net); Pro had nothing to sell                   |
| License USD 8/month, Cloud USD 24/month  | ADR-0046, `packages/domain`   | Built as placeholders for the account screens; no billing behind them |

## Why USD 15

### What competitors charge

Checked 2026-10-18 on the vendors' pricing pages unless noted.

| Product                            | Price                               | What it is                                                      |
| ---------------------------------- | ----------------------------------- | --------------------------------------------------------------- |
| Cluely Pro                         | USD 19.99/month, unlimited          | Live AI assistant over meetings and screen                      |
| Granola Business                   | USD 14/user/month                   | Meeting notes                                                   |
| Otter Pro, Fireflies Pro           | about USD 17/month, USD 8–10 annual | Meeting transcription and notes (secondary sources)             |
| LockedIn, Final Round, Parakeet AI | USD 50–150/month                    | Interview assistants (secondary sources written by competitors) |

Yui combines live transcription, screen understanding and contextual answers, which is closer to
Cluely than to a note-taker. USD 15 sits under Cluely's unlimited plan and level with Granola, and
is far from the interview-assistant tier, which Yui deliberately does not position against
(see [Polar eligibility](#polar-eligibility-blocking)).

### What Polar keeps

Polar Starter: 5% + USD 0.50 per payment, plus 1.5% for non-US cards. Assume non-US cards.

| Charge         | Fee      | Net        | Net per month |
| -------------- | -------- | ---------- | ------------- |
| USD 15/month   | USD 1.48 | USD 13.53  | USD 13.53     |
| USD 144/year   | USD 9.86 | USD 134.14 | USD 11.18     |
| (USD 10/month) | USD 1.15 | USD 8.85   | USD 8.85      |
| (USD 6/month)  | USD 0.89 | USD 5.11   | USD 5.11      |

Not included: Stripe payout fees passed through by Polar (USD 2 per month with payouts, 0.25% +
USD 0.25 per payout, 0.25–1% currency conversion), refunds, and taxes in Peru.

### What a question costs (estimate, not measured)

DeepSeek Flash, peak price (USD 0.30 input, USD 1.20 output per million tokens; off-peak is half).

| Profile | Input / output tokens | Cost       | 500 questions |
| ------- | --------------------- | ---------- | ------------- |
| Light   | 5k / 1k               | USD 0.0027 | USD 1.35      |
| Typical | 20k / 1.5k            | USD 0.0078 | USD 3.90      |
| Heavy   | 60k / 3k              | USD 0.0216 | USD 10.80     |

The token counts are assumptions: a transcript window plus one screenshot per question, with a
longer context for the heavy profile. Even a user who spends all 500 questions at the heavy profile
costs less than the annual plan's USD 11.18 net. The earlier USD 12 / 1,000 plan would cost USD 21.60
for the same user.

## Calibrating the allowance

The 500 figure is replaced by a measured one before charging.

1. **Data:** two weeks of the owner's own answers on the candidate Cloud model, using the billed
   token totals the desktop records per run (ADR-0041).
2. **Metric:** **cost per question**, the sum of every model call made to answer one user question,
   at p50 and p95.
3. **Rule:** `allowance × p95 ≤ USD 11.18` (a user who spends the whole allowance at the expensive
   end still breaks even on the annual plan), and `allowance × p50 ≤ USD 5.59` (a typical full user
   costs at most half the annual net). Round down to a number that reads well.
4. **Recheck** the rule when the Cloud model, its price, or the prompt size changes.

## Trial and question accounting

- **Grant:** 30 questions per account, once. Granted at sign-up; the counter starts with the first
  real session (a session that is not the onboarding practice call).
- **Abuse:** one trial per account, plus per-account rate limits and a global daily trial budget in
  the gateway. Stronger multi-account checks wait for evidence of abuse.
- **One question** is one explicit user action (Ask, a quick action). If answering it takes several
  model calls, the user is charged one; the gateway records the cost of all of them.
- **Counted:** an answer whose first token reached the user, including one the user interrupted
  afterwards (ADR-0032 keeps interrupted answers).
- **Not counted:** a provider or network error, and a cancel before the first token.
- **Reserve → confirm → release:** the gateway reserves one question before calling the model,
  confirms it on the first streamed token, and releases it on error or early cancel. Reservations
  expire, so a crashed request returns its question.

## Exhaustion

- During a live session the balance is allowed to go below zero; Cloud keeps answering until the
  session ends. The overrun is recorded in the ledger and not carried into the next period. What
  bounds a runaway overrun is open (question 6).
- When the session ends with no questions left, the next session runs on Local or BYOC, whichever
  the user chose. The trial-end dialog (ADR-0051) offers Keep Cloud (opens the web checkout), Switch
  to Local, or Use my own key. It is never shown during a call.
- Yui never becomes unusable: transcription, history and existing notes stay available whatever the
  balance.

## Billing architecture

- **Polar sells, the gateway counts.** Polar holds the subscription; the Yui Gateway (on
  `apps/server-hono`) holds the question balance and ledger in Neon.
- **`BillingProvider` port** in the application layer: create a checkout, open the customer portal,
  verify and parse a webhook, read subscription state. `infra-billing-polar` implements it.
- **Webhooks are the source of truth.** Verified signature, idempotent by event id, applied in
  order of the subscription's own timestamps. Relevant events: `subscription.active`,
  `subscription.updated`, `subscription.canceled` (cancel requested; access continues until the
  period ends), `subscription.uncanceled`, `subscription.past_due`, `subscription.revoked` (access
  ends), `order.paid`, `order.refunded`.
- **The success redirect only refreshes.** After checkout the browser lands on a page that opens
  `yui://billing/refresh`; the app re-reads entitlements from the API. If the webhook has not
  arrived yet, the app shows "Activating…" and refreshes again.
- **Products in Polar** (created after the blockers clear):

  | Product           | Price           | Metadata                                                       |
  | ----------------- | --------------- | -------------------------------------------------------------- |
  | Yui Cloud Monthly | USD 15, monthly | `product=yui`, `plan=cloud`, `interval=month`, `questions=500` |
  | Yui Cloud Yearly  | USD 144, yearly | `product=yui`, `plan=cloud`, `interval=year`, `questions=500`  |

  Fixed recurring prices only: no metered, seat or per-unit pricing, and no Polar trial (it needs a
  card). `questions` is the monthly allowance the gateway grants for that product; the gateway's
  own copy wins if they disagree. The product and the brand are "Yui — Invisible Assistant"; Cloud is
  a plan of it.

## Accounts

Sign-in is required for every mode and comes before the Answers step of onboarding (ADR-0054).

- **Flow (ADR-0051, unchanged):** the app opens `yui.app/auth/desktop` with PKCE; the website
  authenticates and the user authorizes the Mac; the app receives `yui://auth/callback`. Fallback:
  device code. The session token lives in the macOS Keychain.
- **Methods:** Google, GitHub, or a 6-digit code sent by email. No magic link: a code works when
  the email is opened on another device, and the desktop flow already returns through the browser.
- **What the account knows:** the plan, the trial and the question balance. In Local and BYOC no
  audio, transcript, screenshot, answer or API key is sent to Yui's servers; API keys stay in the
  Keychain and are never synced.
- **The desktop shows** the plan, a usage meter, "Upgrade" and "Manage subscription"; both buttons
  open the web (Polar checkout and Polar customer portal).

## Polar eligibility (blocking)

Polar's [acceptable use policy](https://polar.sh/docs/merchant-of-record/acceptable-use) lists
"Resume, hiring, or exam tools" and "AI Content Generation tools" as restricted categories that may
not be accepted, decided case by case. The landing today opens on the Interviews scenario
(`apps/web-hono/src/components/landing/use-cases.tsx`).

Actions before submitting the account for review:

1. The landing opens on Meetings; Yui is described as a meeting and productivity assistant.
2. The owner asks Polar support in writing, with Yui's real description, whether it qualifies.
3. Decide where Yui is sold:

| Option                                   | For                                                                    | Against                                                                                                                    |
| ---------------------------------------- | ---------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| A. Yui inside the Niway organization     | One onboarding, one payout, one dashboard; already set up              | A rejection or later suspension over Yui also stops Kaipu's sales and payouts                                              |
| B. A separate Polar organization for Yui | Kaipu is isolated from any Yui decision; separate branding on receipts | A second review and identity check; a second USD 2/month payout fee; not verified that Polar allows it for the same person |

**Recommendation:** ask Polar about both in the same written question. Choose B if Polar's answer
is anything short of a clear yes for Yui, or if Polar allows several organizations per person
without friction; otherwise A.

## Sources and unverified claims

- Polar fees: <https://polar.sh/resources/pricing> (checked 2026-10-18).
- Polar webhook events: <https://polar.sh/docs/integrate/webhooks/events> (checked 2026-10-18).
- Polar acceptable use: <https://polar.sh/docs/merchant-of-record/acceptable-use> (checked 2026-10-18).
- Cluely: <https://cluely.com/pricing>; Granola: <https://www.granola.ai/pricing> (checked 2026-10-18).
- Otter and Fireflies: secondary comparison sites; prices disagree between sources.
- Interview assistants: blogs by competing vendors (OphyAI, Final Round AI); not verified.
- DeepSeek pricing: <https://api-docs.deepseek.com/quick_start/pricing> (checked 2026-10-18).
- **Unverified:** the token counts per question, whether DeepSeek Flash is good enough, whether Polar
  accepts Yui, whether Niway is an Early Member, and whether one person may hold two Polar
  organizations.
- Earlier context: the business pages under `apps/documentation/src/content/docs/business/`, and a
  2026-10-18 handoff that predated the owner's decisions recorded here.

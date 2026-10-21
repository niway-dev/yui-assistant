# Account sign-in and billing — what is built, what is missing

Working document. The PR that ships the last item deletes it; git keeps it.

Backlog: csdev19/invisible-assistant#183. Decisions it executes (all proposed, none implemented):
[ADR-0051](../adr/0051-desktop-account-via-browser-sign-in.md) (browser sign-in, PKCE, device
code, Keychain), [ADR-0052](../adr/0052-polar-billing-behind-a-port.md) (Polar, gateway-owned
balance), [ADR-0053](../adr/0053-launch-pricing-and-question-allowance.md) (Cloud USD 15/month,
500 questions, 30-question trial),
[ADR-0054](../adr/0054-an-account-for-every-mode.md) (sign-in required for every mode). Spec:
[`docs/specs/2026-10-18-yui-pricing-design.md`](../specs/2026-10-18-yui-pricing-design.md).

Designs (Claude Design project `b794d6a2-22f2-442a-850d-f9df797d9a7b`): **App 3 Onboarding v2**
(header "Onboarding v3 · account-first · 18 Oct") and **App 4 Sign-in and Billing**.

This plan decides nothing new. It records a readiness review done on 2026-10-18/19 against `main`
(`35e374c`): which parts of the designs and ADRs exist in code, which are simulated, and the order to
build the rest. Nothing below was verified in the running app; the review read code, PR bodies and
the designs.

## Resume here (new session, no prior context)

Everything needed to continue is in this file and the links below. The conversation that produced
it does not need to be reread.

**How the decisions got here.** The business pages (Product & Business in `apps/documentation`) came
from #174: three modes (Local, Yui Cloud, BYOC), the free-trial research, onboarding, desktop sign-in
and billing. Later #183, the pricing spec and ADR-0052…0054 superseded their prices and the "no
account for Local/BYOC" premise. The owner confirmed on 2026-10-18 that **no unregistered user can use
the product**: free Cloud questions and the downloadable Local models are the free offer, both
behind sign-in. ADR-0054 records that.

**Still waiting on the owner.** Open decision 1 (offline) and the build order in the summary were
proposed to the owner but not confirmed. Ask about them before starting area 3.

**Reading the designs.** Use the `claude_design` MCP with project `b794d6a2-22f2-442a-850d-f9df797d9a7b`,
files `App 3 Onboarding v2.dc.html` and `App 4 Sign-in and Billing.dc.html`. Both files are over the
read cap (about 80–90 KB), so a read saves to disk. Strip the `style`/`class` attributes and the
`<style>` blocks to get the copy and the state logic down to about 40–55 KB. In App 4, the
`SC = { … }` scenario list at the start of the script names every sign-in state. In App 3, `WORLDS`
does the same for onboarding, and `map` lists what each screen simulates.

**Where to start.** Area 1 (server sign-in), in `apps/api/src/lib/auth.ts` and
`packages/infra-auth/src/config/`. Before writing code, confirm the installed `better-auth` version
(≥ 1.6.11 for `deviceAuthorization`) and check that the `emailOTP` plugin exists for it.

**Checks per PR.** `bun run verify` from the repo root (it builds the packages first). For desktop
changes, also run `cd apps/desktop && bunx vitest run`. Docs: `cd apps/documentation && bun run build`.

**Do not redo.** The readiness review below is complete as of `35e374c`. If `main` has moved, check
`git log 35e374c..origin/main -- apps/desktop/src/main/account apps/api apps/web docs/adr`
and update only the rows that changed.

## Summary (one minute)

**The desktop UI exists; everything that makes it real does not.** PRs #176, #177 and #178 built
Settings › Account, the onboarding stages with the Cloud sign-in panel, the trial-end dialog and the
practice call, all driven by a **simulated account adapter** (no network, no browser, snapshots say
`simulated: true`). Missing: the server sign-in methods and desktop endpoints, the web pages on
askyui.app, the `yui://` deep links and the real adapter, the Yui Cloud provider, the gateway and
Polar. The desktop also still follows the pre-ADR-0054 flow (sign-in only for Cloud) and the
superseded USD 10/month copy.

Recommended order: **server sign-in → web pages → real desktop adapter → account-first welcome →
Cloud provider and gateway → Polar.** Sign-in is what blocks a launch; the welcome screen is a small
change once a real adapter exists.

## What is on `main`

| Piece                                                                  | State                                                                                            | Where                                                                                                                                                       |
| ---------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `AccountService` port, `account:*` IPC, `AccountSnapshot`              | Real contract                                                                                    | `apps/desktop/src/main/account/account-service.ts`, `src/shared/types/account.ts`                                                                           |
| Simulated account adapter                                              | **Simulated**; keeps a demo account in `userData/account.json`                                   | `apps/desktop/src/main/account/simulated-account-adapter.ts`                                                                                                |
| Settings › Account (plan, usage, sign-out)                             | UI real, data simulated; "Get 200 more" and "Manage on yui.app" only log                         | `apps/desktop/src/renderer/src/features/account/`                                                                                                           |
| Trial-end dialog (three exits, never mid-call)                         | UI real, triggered by the simulated account                                                      | `features/account/trial-end-dialog.tsx`                                                                                                                     |
| Onboarding: full window, Parakeet auto-download                        | Real                                                                                             | `features/onboarding/` (#176)                                                                                                                               |
| Welcome + sign-in screen; Stage 1 Cloud card (disabled, "Coming soon") | UI real; the card shows no account status; **Cloud answers absent** (no provider, nothing saved) | `welcome-screen.tsx`, `sign-in-panel.tsx`; `cloud-account-status.tsx` was removed on `feat/answering-registry` (the Cloud card is now a disabled tree card) |
| Onboarding Stage 1: Local and Own key cards                            | Real (`llmModels`, credentials API)                                                              | `answers-step.tsx`                                                                                                                                          |
| Stage 2 permissions; screen-recording relaunch notice                  | Permissions real; **"Relaunch now" not wired** (no relaunch IPC)                                 | `readiness-stage.tsx`                                                                                                                                       |
| Stage 3 "Create thread"                                                | Real (`meetings.create`); thread instructions not saved; style card illustrative                 | `conversation-stage.tsx`                                                                                                                                    |
| Practice call                                                          | **Simulated**: scripted timers, no audio, capture or model                                       | `practice-call.tsx`                                                                                                                                         |
| Website accounts (better-auth on Neon)                                 | Real: Google, Apple, **magic link**, email+password; plan and device tables                      | `apps/api/src/lib/auth.ts`, `packages/infra-auth` (ADR-0046)                                                                                                |
| Magic-link / email delivery                                            | Resend if configured, else console (local); **never sent live**                                  | `packages/infra-auth/src/config/magic-link.ts` (ADR-0056)                                                                                                   |
| Plan constants                                                         | Superseded values (License USD 8, Cloud USD 24, 14-day trial)                                    | `packages/domain` (ADR-0046)                                                                                                                                |
| Public pricing                                                         | Shows Cloud USD 15/month or USD 144/year, 500 questions, "not on sale yet"                       | `apps/web` Home `#pricing` (#185)                                                                                                                           |

The flow pages already describe this split: `desktop/flow/onboarding.mdx` (table "What is real and
what is simulated") and `desktop/flow/settings.mdx`.

## Gaps, by area

Each item names the decision it implements. Tick it in the PR that ships it.

### 1. Server sign-in (`apps/api`, `packages/infra-auth`)

- [ ] **GitHub** social provider, env-gated like Google (ADR-0054 §3).
- [ ] **Google credentials**: the provider is wired and env-gated (`GOOGLE_CLIENT_ID` /
      `GOOGLE_CLIENT_SECRET`), but no OAuth client exists yet. The owner creates a "Web application"
      client in Google Cloud Console with the redirect URIs in `apps/api/.env.example`, then
      sets both vars locally and in the API Worker. A failed or cancelled Google sign-in now returns
      to `/login` with a message (`errorCallbackURL`); the happy path has not been run.
- [ ] **6-digit email code** (better-auth `emailOTP`, not verified) replacing the magic link for Yui
      sign-in (ADR-0054 §3). Decide whether the template's email+password stays (ADR-0046 kept it).
- [x] **A real email sender** behind `SendMagicLink` / the OTP port. Today anyone who reads the
      Worker logs can sign in as the user (ADR-0046 Consequences). **Blocks any deployment.**
      Done in ADR-0056 (`packages/infra-email`, Resend): a deployed host with no key now refuses to
      send instead of logging the link. Still to do before a deploy: set `RESEND_API_KEY` and
      `AUTH_EMAIL_FROM` on the Worker, and send one real email (never done).
- [ ] **Device authorization** (RFC 8628) for the code fallback: better-auth `deviceAuthorization`
      plugin, **version ≥ 1.6.11** (CVE-2026-45337: earlier 1.6.x let any session approve any
      pending code). Codes valid 10 minutes (ADR-0051 §2).
- [x] **Desktop authorization code + PKCE exchange**: issue a short-lived code after "Authorize",
      exchange code + verifier for a desktop session; revocable per Mac. Done on the server and the
      web page with `@better-auth/electron` (ADR-0059, branch `feat/desktop-sign-in-server-web`);
      the desktop client is the next PR, and nothing has been run against a real browser yet.
- [ ] **Entitlements endpoint** the desktop reads: signed-in user, plan, trial remaining (30, from
      the first real session), balance. Replace the ADR-0046 plan constants (ADR-0053 Consequences).

### 2. Web pages (`apps/web`, on askyui.app)

From App 4's browser column. Routes are the design's; the host depends on #180/#181 (below).

- [x] `/login` sign-up asks for no plan (Claude Design **Web 3 Login**). Both modes land on `next` or
      `/dashboard`, and an account without a plan picks one on `/dashboard/plan`. The `?plan=`
      intent that carried the old form's choice is gone.

- [ ] `/auth/desktop` — sign-in options (Google, GitHub, email code) with "Yui on your Mac is waiting".
- [ ] Email-code entry ("Check your email", 6 boxes, 10-minute expiry, Resend).
- [ ] `/auth/desktop/authorize` — "Sign in to Yui on this Mac?", account shown, **Switch account**,
      **Not me**, device name.
- [ ] `/auth/desktop/done` — success, "Yui didn't open? Click here · Use a code instead".
- [ ] `/activate` — enter the device code.
- [ ] Expired-link and "Not me" pages.
- [ ] `/upgrade?plan=…` with a one-time token so the browser need not share the app's session
      (App 4 footer); then Polar checkout (area 6).

### 3. Real desktop adapter (`apps/desktop/src/main/account/`)

- [x] Register `yui://` (`app.setAsDefaultProtocolClient('yui')`, only in a packaged build; the
      electron-builder `protocols` entry), handle `open-url` on macOS (subscribed before ready and
      buffered) and the single-instance `second-instance` argument. Only `auth/callback` is handled;
      `billing/refresh` is reserved and ignored (ADR-0059). Done in PR 3
      (`feat/desktop-sign-in-client`); the OS routing to a packaged build has not been run.
- [x] Open the browser at `askyui.app/auth/desktop` with `state` + PKCE challenge (made and kept by
      `@better-auth/electron`'s client, which also refuses a code whose state it does not know; the
      signed `set-auth-token` is what is stored);
      3-minute wait, then the timeout state. Done in PR 3.
- [ ] Device-code path: request, show, poll, expire. **Deferred** (ADR-0059): the paste-a-code path
      covers development builds and a blocked scheme meanwhile.
- [x] Session in the Keychain via `safeStorage` (ADR-0051 §5), never in `account.json`:
      `userData/account.enc`, atomic write; without `safeStorage` the session stays in memory and the
      snapshot says `canKeepSignIn: false`. Done in PR 3.
- [x] Entitlement refresh on launch and on window focus (at most once a minute; offline keeps the last
      good snapshot, a 401 signs out). **On `billing/refresh` is not done**: that link is reserved
      until billing exists (area 6).
- [x] "Open browser again" (done in PR 3). "Copy link" is **not built**.
- [x] Swap the adapter in `src/main/index.ts`; the simulated adapter, the `account:demo` channel and
      every demo control and "Simulated" label are removed (PR 3). The Cloud trial is `untracked`
      ("not tracked yet") until the gateway counts questions (area 5).

### 4. Desktop UI catch-up

- [x] **Account-first welcome screen** before Stage 1, for every mode (ADR-0054 §1; App 3 v2 "W").
      Stage 1 then only picks where answers run; the sign-in panel moves out of the Cloud card.
      Welcome copy: "Your account is only for your plan…" (ADR-0054 §2). Done on the simulated
      adapter (`feat/desktop-sign-in-first`); not checked against a real sign-in.
- [x] Remove "Private · no account" / "Your API · no account" from the Local and Own key cards, and the
      signed-out Local-user state in Settings › Account (App 4 `settingsAnon`). Done: Settings
      draws only the signed-in account, and signing out lands on the welcome screen.
- [ ] Prices: every "$10/month" / "$10/mo" string in `packages/i18n/messages/*.json` → USD 15/month
      (ADR-0053). Remove "Get 200 more · $5" (`top-up` target; ADR-0052 excludes packs) and, until Pro
      exists, the `pro` entitlement, the `upgrade-pro` target and the "Pro licence" wording in
      `signedOutBody` (ADR-0053 §2 defers Pro). See `src/shared/types/account.ts`.
- [ ] Wire "Relaunch now" (needs a relaunch IPC that resumes at Stage 2).
- [ ] Real practice call (clip through the real pipeline, decrements the real trial) — after area 5.
- [ ] Not built from the design: "Explore a sample workspace", the interview job-description box.

### 5. Yui Cloud answers and the gateway

- [ ] A Yui Cloud reasoning provider in the desktop, calling the gateway with the account token
      (ADR-0038: the chosen provider is the only provider; routing happens inside Cloud).
- [ ] Gateway on `apps/api`: reserve → confirm on first token → release on error/cancel;
      expiring reservations; ledger on Neon (ADR-0052 §3, ADR-0053 §4).
- [ ] "First real session" signal from the app (trial counts from it, ADR-0053 §3).
- [ ] Grace inside a live session; limit applied at the end (ADR-0053 §5).
- [ ] BYOC providers DeepSeek and OpenRouter shown by the design are **not** in the app; each needs
      its own ADR, like ADR-0030/0031.

### 6. Polar

Blocked on Polar's written eligibility answer and on calibrating the 500-question allowance (#183).

- [ ] `BillingProvider` port + `infra-billing-polar` (ADR-0052 §2).
- [ ] Products: fixed recurring USD 15/month and USD 144/year with metadata (ADR-0052 §6).
- [ ] Signed, idempotent webhook endpoint → entitlements (ADR-0052 §4).
- [ ] Success page redirects to `yui://billing/refresh`, grants nothing (ADR-0052 §5).
- [ ] Customer portal link from Settings › Account "Manage".

## Open decisions to settle while building

1. **Offline behaviour for Local and BYOC.** ADR-0054 makes the account mandatory but leaves open what
   a signed-in Mac does when the refresh fails. Proposal from the review: require sign-in **once**, at
   first run, and never gate Local or BYOC on a later refresh. A free, private, offline mode should not
   stop because askyui.app is unreachable; the trial is still one per account. Without this, a server
   outage blocks every user, including those who never use Cloud.
2. **ADR number clash.** Open PR #180 adds `docs/adr/0052-landing-and-dashboard-on-separate-hosts.md`,
   but `main` already has `0052-polar-billing-behind-a-port.md`. #180 needs renumbering before merge.
3. **Which host serves `/auth/desktop` and `/activate`.** #180/#181 move the account dashboard to its
   own host. The desktop opens one fixed URL; pick it before area 3.
4. **App 4 design copy is stale.** It still says "Local and BYOC never ask for an account" and USD
   10/month, and shows the Pro licence and the USD 5 pack. Update the design so the next
   implementation does not reintroduce them. **Web 3 Login** has the same problem: its sign-up copy
   says "the first 14 days are free" and "Choose License or Cloud after signing in". The code uses
   the landing's pricing wording instead; the design file was not edited.
5. **Email+password on the website.** ADR-0054 drops the magic link for Yui; the template's
   password routes are still on. Keep or switch off?
6. **Does the practice question count against the 30?** The design counts it; ADR-0053 counts from the
   first _real_ session. They disagree.

## Ground rules

- Every PR keeps `bun run verify` green and the app usable: the simulated adapter stays the default
  until the real one passes against a deployed server.
- The renderer never receives a token (ADR-0051 Consequences).
- Each PR updates the flow pages it changes (`desktop/flow/onboarding.mdx`, `settings.mdx`) and the
  Status line of the ADR it implements.

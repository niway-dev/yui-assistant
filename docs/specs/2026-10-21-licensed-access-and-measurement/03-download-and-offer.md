# Public download, offer, and early-access experiment

> Proposed experience and copy, not published copy. Download and quota claims must follow shipped evidence, not these mockups.

## Journey

**Landing → public installer → first launch → browser sign-in → setup → first useful session → return → license.** Sign-in remains required before use, not before obtaining the installer. Keep a secondary Sign in action for returning customers.

Primary CTA: `Download for Mac`; secondary: `See how it works`. Show verified processor/OS requirements and `An account is required to use Yui.` A visitor on an unsupported platform should learn the restriction before downloading. Do not imply Intel/Windows support from a generic “desktop” label.

The existing `DOWNLOAD_URL` switch already drives nav/hero/closing and dashboard links. Reuse it or its verified manifest successor rather than implement unrelated CTA rules in each component.

## Evidence-backed gaps from the first audit

**Download is disabled, not merely behind login.**
Evidence: `apps/web/src/config.ts:18` is null; `components/landing/site-links.ts:48` and `components/dashboard/dashboard-shell.tsx:65` depend on it. The preceding live GitHub audit found `desktop-v0.3.1` with no assets and a signing failure.
Action: verify current release state, public URL, signature/notarization and real install before enabling Download. A tag is not a downloadable build.

**Permanent-free positioning contradicts the new intended offer.**
Evidence: the fetched `/en` page says “Local and your own AI are free” in hero and pricing; ADR-0053 originally authorizes that claim, now replaced in direction by ADR-0075.
Action: update every locale and surface together after confirming what access the release actually enforces. A footnote alone does not correct a large “Free” badge.

**Cloud quotas are not a reliable launch promise.**
Evidence: ADR-0070 replaces questions with proposed weighted credits; `allowedChoices` does not enforce account entitlements and Yui Cloud has no shipped model.
Action: present Cloud as coming soon; do not publish 500 questions, 30 free questions, or a new credit number as an available purchase.

## Offer presentation

Separate **commercial access** from **inference choice**. Recommended pricing presentation: one Yui License offer describing Local and BYOK, with an explanatory comparison of those modes. Yui Cloud is a future hosted service, not a third available free/paid card of equal readiness.

Draft copy once the five-session implementation exists:

> Try Yui in five real sessions. No time limit per session. Continue with a Yui license using models on your Mac or your own AI keys. Your AI provider's charges are separate.

“Real” must link to the useful-session explanation: a session counts the first time Yui answers something you asked for; transcription alone and the automatic summary do not count. Do not hide the consumption trigger in legal text alone. A Local extension is shown on the account that receives it, not advertised as unlimited free Local for everyone.

Draft copy if early access is explicitly approved and actually available:

> Free during early access. A paid Yui license is planned for Local and Bring Your Own Key. We'll explain any change to your free access before it takes effect. Your AI provider's charges are separate.

Do not show both an active early-access grant and a decrementing five-session counter unless the owner chooses a different accounting rule. Do not invent a trial deadline or promotion end date.

## Early access first, then the trial

Owner decision (2026-10-21): the first public release runs as explicit early access while no purchase works. Claude Design designs the entry, the disclosure and the transition; it does not re-decide the sequence. The underlying hypothesis still holds and is still unproven: reducing purchase friction until users experience a successful real session increases activation and gives onboarding feedback, but it is not evidence of willingness to pay.

Design the transition from state 1 to state 2:

1. **Explicit early-access cohort, then a notified transition (decided first release).** Best for product validation; weakest for learning price acceptance. Still needs a cohort definition, transition notice, effective date and the actual access policy. Enabling checkout does not end it by itself.
2. **Five-session trial from first public use.** Stronger conversion signal; failed installation/setup can dominate the first cohort. Requires working metering and a truthful action after exhaustion, even if checkout is not yet ready.

If payment is not available, never send exhausted users to a dead “Subscribe” button. Design the explicit state (e.g. purchase unavailable with a request-access route or an approved promotion). The owner must choose the access consequence before enforcement goes live.

Metrics: public download intent, successful sign-in, desktop activation, first useful session, second useful session, trial exhaustion and verified purchase. Separate anonymous visitor denominators, account denominators and opt-in diagnostic cohorts. Do not calculate a universal install rate from opt-in launch events.

## Positioning and proof

The owner's developer/interview scenario is a customer hypothesis worth testing. Ask Claude Design to explain one concrete permitted preparation/practice or live-assistance workflow, and challenge whether it communicates value to developers without promising interview success. Keep the existing rules-of-use statement; do not hide the real use case from payment-provider review.

Use an actual recorded product flow once verified. Existing illustrative examples and the scripted onboarding practice call must stay labeled illustrative/simulated. No unsupported claims of universal invisibility, zero latency, or guaranteed results.

## Copy migration surface

Review landing EN/ES catalogs, features, CTA helpers, metadata/JSON-LD, login notices, dashboard plan/upgrade UI, desktop onboarding/settings/trial-end states, i18n strings, terms/privacy, and business/flow docs. Search “free”, old prices, trial days, questions, and BYOC/BYOK before shipping. Follow the hub's [product marketing playbook](https://github.com/csdev19/general-knowledge/blob/main/product/product-marketing-playbook.md); no duplicate marketing framework is needed here.

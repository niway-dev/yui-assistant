# ADR 0056 — Sign-in email through Resend on the shared Niway sender

- **Status:** accepted; implemented on `feat/resend-sign-in-email`. No real email has been sent yet
  (see "Not proven" in [`docs/progress.md`](https://github.com/csdev19/invisible-assistant/blob/f1b179aa46f89f0cd79d9130a8aebabaea537553/docs/progress.md#sign-in-email-through-resend-2026-10-19)); not deployed.
- **Date:** 2026-10-19
- **Relates to:** [ADR-0046](0046-website-accounts-on-better-auth-and-neon.md) (the magic-link
  port, and the "console only" consequence this ADR closes),
  [ADR-0054](0054-an-account-for-every-mode.md) (plans a 6-digit code on the same port),
  [ADR-0002](0002-clean-room-policy.md) (rule 5: no reuse of Kaipu code without a per-package ADR).
- **Reusable knowledge:** the hub's
  [Niway transactional email convention](https://github.com/csdev19/general-knowledge/blob/main/infra/transactional-email.md),
  [package pattern](https://github.com/csdev19/general-knowledge/blob/main/packages/transactional-email-package.md)
  and [playbook](https://github.com/csdev19/general-knowledge/blob/main/packages/transactional-email-playbook.md).
  This ADR records only how Yui applies them.

## Context

Until now the magic link was printed to the Worker console (`devConsoleMagicLinkSender`). ADR-0046
named that a blocker: anyone who can read the Worker's logs can sign in as any user, so a real sender
had to exist before the site is deployed.

The owner chose Resend. Niway apps send transactional mail from the shared, already-verified domain
`updates.niway.dev` with the sender in the `AUTH_EMAIL_FROM` variable; Yui's sender is
`Yui <no-reply-yui@updates.niway.dev>`. No domain verification work is needed.

## Decision

| Decision                                                                                                                                                                                                                             | Why                                                                                                                                                        |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| New workspace package `@invisible-assistant/infra-email` following the Rakoi/hub pattern: an `IEmailProvider` interface, a Resend provider, an `EmailService` that renders HTML and plain text, and JSX (React Email) templates      | The hub documents the pattern once for all Niway apps; rendering stays separate from transport, so another provider or the ADR-0054 code email can plug in |
| Templates live **inside** the package, in `src/templates/`; today there is exactly one, the sign-in link                                                                                                                             | Same layout as Rakoi; no separate templates package until a second consumer needs one                                                                      |
| The Resend provider is a plain `fetch` to `https://api.resend.com/emails`, not the `resend` SDK                                                                                                                                      | One POST on Cloudflare Workers; no extra dependency, nothing Node-only to audit, and the test can stub `fetch` directly                                    |
| Sender selection is `selectMagicLinkSender` in `packages/infra-auth`: key and sender set, send through Resend; neither, and `BETTER_AUTH_URL` unset or localhost/127.0.0.1, keep the console sender; neither, any other host, refuse | Local development keeps working with no key, and a deployed Worker can never fall back to writing a working sign-in link into its logs                     |
| New optional env vars `RESEND_API_KEY` (a Worker secret) and `AUTH_EMAIL_FROM`; `BETTER_AUTH_URL` is now also validated (optional) in `infra-env`                                                                                    | Sender selection needs the auth URL; both new vars follow the existing "optional, empty counts as absent" rule                                             |
| A Resend failure (non-2xx or network) throws; the error carries the HTTP status and Resend's short message, never the link, the body or the API key                                                                                  | Sign-in then returns an error the login page already handles, and logs do not become a second copy of the link                                             |
| Content: subject "Sign in to Yui"; HTML plus a plain-text part; states the link signs them in, works 15 minutes, and can be ignored; no images, no tracking pixel, no click tracking                                                 | Minimum a sign-in email needs; the URL is escaped by React when rendered                                                                                   |

## Alternatives rejected

- **Cloudflare Email Service.** Beta, with an undisclosed starting quota, and it needs Workers Paid.
  A sign-in path should not depend on a beta whose limits are unknown. Reopen if it reaches general
  availability with published limits.
- **Copying Kaipu's `infra-email`.** Kaipu's repository is now AGPL, and ADR-0002 rule 5 requires a
  per-package ADR before reusing its code. The decision is to reuse **Rakoi's pattern** instead:
  Rakoi (`niway-dev/rakoi-monorepo`) is the owner's own MIT-licensed project, so its structure and
  code may be adapted. This package follows the hub playbook that documents that pattern; Rakoi's
  source itself was not read while writing it, so no Rakoi code is copied verbatim.
- **The `resend` SDK.** Works, but adds a dependency for one request; kept as an easy swap behind
  `IEmailProvider` if more of the API is ever needed.
- **Keeping the console sender with a "do not deploy" note.** It relies on someone remembering; the
  selection rule makes the unsafe case impossible instead.

## Consequences

- The ADR-0046 hole ("anyone reading Worker logs can sign in") is closed: on a non-local host with no
  key, sign-in fails loudly instead.
- Deploying now requires two settings on the API Worker: `RESEND_API_KEY` (secret) and
  `AUTH_EMAIL_FROM`. The deploy workflow is out of this change.
- Delivery is awaited inside the sign-in request, so a slow Resend call slows the "send me a link"
  click. There is no retry, queue or idempotency key: a failed send shows the page's existing error
  and the user tries again.
- Provider acceptance is not inbox delivery; spam placement depends on the shared Niway domain's
  reputation, which this ADR does not control.
- `packages/infra-auth` gained a vitest setup for the selection logic; `apps/server-hono` gained a
  dependency on `infra-email`. The Worker bundle grew by React and React Email's renderer.

## Non-goals

- Marketing, newsletter or bulk mail; Niway keeps those off this channel.
- The 6-digit code planned by ADR-0054. The same port and `EmailService` should carry it later, with
  its own template.
- Retries, queueing, bounce or delivery tracking, Reply-To, localisation of the email.

## Reopen condition

Reopen if Resend or the shared `updates.niway.dev` domain stops being the Niway standard, if
Cloudflare Email Service becomes generally available with published limits, if sign-in email needs
retries or delivery tracking, or when ADR-0054's code flow is built and needs a second template.

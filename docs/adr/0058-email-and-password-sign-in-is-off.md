# ADR 0058 — Email and password sign-in is off

- **Status:** accepted (2026-10-19, owner decision: "agrégalo bien"). Implemented on
  `feat/no-email-password`, on top of ADR-0056's branch; not deployed.
- **Date:** 2026-10-19
- **Supersedes:** the "Email+password stays enabled" row of
  [ADR-0046](0046-website-accounts-on-better-auth-and-neon.md)'s decision table.
- **Relates to:** [ADR-0056](0056-sign-in-email-through-resend-on-the-shared-niway-sender.md)
  (reuses its local-host check), [ADR-0054](0054-an-account-for-every-mode.md) (Yui's sign-in
  methods).

## Context

ADR-0046 kept better-auth's email + password sign-in on. The template's `/auth/login` and
`/auth/signup` pages and the server's integration tests used it, and removing it "was not needed
for the account screens". No Yui screen offers a password. But the endpoint was still public:
`POST /api/auth/sign-up/email` creates an account for any address, and nobody checks that the
address belongs to the person signing up.

With Google sign-in that becomes an account takeover. better-auth 1.4.18
(`oauth2/link-account.mjs`, `handleOAuthUserInfo`) links a Google account to an existing user with
the same email whenever Google reports that email as verified. It then marks the user verified as
well. Concretely:

1. Someone signs up as `ana@gmail.com` with a password of their choosing.
2. Ana later signs in with Google.
3. Google is linked to that existing user.
4. The person who registered first can still sign in with their password, into Ana's account.

Nothing has been released yet, so no account depends on a password.

## Decision

1. **Email + password sign-in is off.** `baseConfig` in `packages/infra-auth` sets
   `emailAndPassword.enabled: false`.
2. **Only local integration tests can turn it on,** with `EMAIL_PASSWORD_AUTH=enabled` (in
   `.env.test` and in `pr-integration.yml`). `emailPasswordSignInEnabled` refuses that value when
   `BETTER_AUTH_URL` is not a local address. It throws at Worker startup, so a misconfigured deploy
   fails loudly instead of running with an open sign-up. The deploy workflow never sets the
   variable.
3. **The template's password pages are deleted:** `/auth/login`, `/auth/signup`, `sign-in-form.tsx`
   and `sign-up-form.tsx`. The template's `/todos` example now sends signed-out visitors to Yui's
   `/login?next=/todos`.

## Alternatives rejected

- **Keep it on, but require email verification for password sign-in**
  (`requireEmailVerification`). That needs a verification email and keeps a second sign-in method
  nobody asked for. It also leaves the linking path to reason about.
- **Disable implicit account linking** (`accountLinking.disableImplicitLinking`). Then a person who
  first used a magic link and later Google would get "account not linked" instead of one account.
  This penalises the normal path to defend against a method Yui does not offer.
- **Delete email + password entirely, tests included.** The integration tests would need another
  way to create a session, which is a larger change. The local-only switch keeps them as they are.

## Consequences

- **Production signs in only with Google, Apple or the emailed link.**
- **Running the server's integration tests locally requires `EMAIL_PASSWORD_AUTH=enabled` in
  `.env.test`.**
- **The password hashing functions stay in `baseConfig`,** unused outside tests.

## Non-goals

- Passkeys, or a 6-digit email code (ADR-0054 plans the code).
- Removing the template's `/todos` example.

## What would reopen this

- A product reason to offer passwords, such as a customer who cannot use Google, Apple or email
  links. It would come back with email verification required.
- Integration tests moving to a different way of creating sessions, which would let the switch go
  away.

## Amendment (2026-10-19)

The takeover path in the Context was read against better-auth 1.4.18. In 1.7.11 (the version now
pinned) `handleOAuthUserInfo` also refuses to link a provider account to an existing user whose
local email is unverified (`accountLinking.requireLocalEmailVerified`, default `true`;
`oauth2/link-account.mjs`). The decision is unchanged: email + password stays off, and we keep that
default.

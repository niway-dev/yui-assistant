# @invisible-assistant/cloud

Yui's Convex backend: Better Auth (magic link, Google/GitHub/Apple, desktop `@better-auth/electron`,
signed bearer tokens) plus the future `/api/v1/*` account API. It is a pure backend: the web app
stays on Cloudflare Workers at `askyui.app` and proxies `/api/auth/*` and `/api/v1/*` here.

## Run locally

```bash
bun run --cwd apps/cloud dev       # convex dev
bun run --cwd apps/cloud codegen   # update convex/_generated
bun run --cwd apps/cloud check-types
bun run --cwd apps/cloud test
```

Variables are stored on the deployment; see [`.env.example`](.env.example). Without valid required
variables the deployment still loads, and every auth or health request answers
`503 SERVER_NOT_CONFIGURED` while the logs name only the variables at fault.

## Proxy channel

Only the `apps/web` Worker should reach this deployment. Every `/api/auth/*` and `/api/v1/*`
request must carry:

- `X-Yui-Proxy-Secret`: the shared `PROXY_SECRET`, compared in constant time.
- `X-Yui-Client-IP`: Cloudflare's `cf-connecting-ip`, forwarded by the Worker. It is the only
  address used for rate limiting; `x-forwarded-for` is ignored.

## Security invariants

- `withoutUnsignedBearer` strips bare session ids before Better Auth sees any request, including
  direct `auth.api.getSession` calls through `getSession`.
- Magic-link requests are limited per caller IP (5 per 60 s) and per target email (1 per 60 s) in
  the `rateLimits` table; keys are SHA-256 hashes, never raw IPs or emails. Expired rows are pruned
  by the `crons.ts` job.
- OAuth tokens are encrypted at rest (`encryptOAuthTokens: true`); session cookies are
  `SameSite=None; Secure; HttpOnly`.
- Without Resend configured, a deployed host refuses to send magic links rather than logging a
  working sign-in link.
- Deleting a Better Auth user runs `triggers.user.onDelete` (`deleteUserData`) in the same
  transaction, since Convex has no cascade deletes.

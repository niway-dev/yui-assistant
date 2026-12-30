# apps/ops (`ops.askyui.app`)

The Yui operator panel: `niway-admin-kit` 1.2.0's `AdminPanel` with only the `features` add-on and
a host `People` section, on its own Cloudflare Worker (`yui-ops`) and its own D1 database
(`yui-ops`). A session only comes from Cloudflare Access: the page signs in by itself through
`POST /api/auth/cf-access/session`, which verifies the Access JWT and requires its email in
`OPERATOR_EMAILS`. See [ADR 0095](../../docs/adr/0095-ops-panel-on-worker-d1-and-admin-kit.md) and
the living doc [ops panel](../../apps/documentation/src/content/docs/features/ops-panel.mdx).

## Run it locally

From `apps/ops`:

1. `cp .env.example .env` (never `.dev.vars`). The example values are local placeholders only.
   Alternatively, from the repository root, `bun run env:pull --only apps/ops/.env` writes it
   from Infisical tag `yui-ops`.
2. `bun scripts/dev-access-token.ts owner@example.com`: prints an `ACCESS_JWKS_JSON` line and a
   JWT for that email (which must be in `OPERATOR_EMAILS`). Paste the `ACCESS_JWKS_JSON` line into
   `.env`. The key lives in `.env.dev-access-key` (ignored by git), so the line stays valid.
   `ACCESS_JWKS_JSON` is honoured only while `BETTER_AUTH_URL` is a loopback `http` origin.
3. `bun run db:migrate:local`: applies `migrations/` to the local D1.
4. `bun run dev`: it builds the panel's files into `dist/client` first, then starts the Worker on
   `http://localhost:3002` with its inspector on port 9231.

Send the JWT as the `Cf-Access-Jwt-Assertion` header on every request, including the page:

- In a browser: a header-modifying extension for `localhost:3002`, then open
  `http://localhost:3002/`.
- With curl:

  ```sh
  JWT='<the printed token>'
  curl -H "Cf-Access-Jwt-Assertion: $JWT" http://localhost:3002/healthz
  curl -c jar -X POST -H "Cf-Access-Jwt-Assertion: $JWT" -H 'Origin: http://localhost:3002' \
    -H 'Content-Type: application/json' -d '{}' \
    http://localhost:3002/api/auth/cf-access/session
  curl -b jar -H "Cf-Access-Jwt-Assertion: $JWT" http://localhost:3002/api/auth/features/config
  curl -b jar -H "Cf-Access-Jwt-Assertion: $JWT" http://localhost:3002/api/ops/people
  ```

**Never set `ACCESS_JWKS_JSON` in production.** It replaces Access's real signing keys. The Worker
ignores it (and logs one warning) unless `BETTER_AUTH_URL` is a loopback http origin.

## Tests and checks

```sh
bun run check-types
bun run test          # builds the panel first (wrangler's assets directory), then Vitest on the Workers runtime with a local D1
bun run gen:auth-sql  # prints the full schema; after a model change, diff it by hand into a new numbered migration
bunx wrangler deploy --dry-run --outdir "$TMPDIR/ops-dryrun"
```

The deploy guard and its tests live in the repository root:

```sh
node .github/scripts/check-ops-deploy-config.mjs
bun test ./scripts/check-ops-deploy-config.test.ts
```

## Routes

| Route                              | Who          | Guard                                                                                                                                |
| ---------------------------------- | ------------ | ------------------------------------------------------------------------------------------------------------------------------------ |
| `GET /healthz`                     | Anyone       | Answers a constant                                                                                                                   |
| `POST /api/auth/cf-access/session` | The operator | Access JWT whose email is in `OPERATOR_EMAILS`                                                                                       |
| `/api/auth/*`                      | The panel    | Access JWT, then Better Auth; admin routes also require the kit's `all` check (operator session whose email is the JWT's email)      |
| `GET /internal/flag-decisions`     | Yui Cloud    | `OPS_API_SECRET` as a bearer token, in place of the Access JWT                                                                       |
| `/api/ops/*`                       | The panel    | Access JWT, then a Better Auth session of an `OPERATOR_EMAILS` address equal to the JWT's email; writes also need an Origin we serve |
| Everything else                    | The operator | Access JWT, then the panel's static files                                                                                            |

## The link to Yui Cloud

Ops and Yui Cloud (`apps/cloud`, Convex) call each other over HTTPS, each proving itself with
`Authorization: Bearer <secret>`, the same value on both sides, 32 characters or more.

| Call                                                                                                 | From      | To                       |
| ---------------------------------------------------------------------------------------------------- | --------- | ------------------------ |
| `POST {YUI_CLOUD_URL}/ops/v1/users.{findByEmail,findByIds,search}`                                   | Ops       | People lookups           |
| `POST {YUI_CLOUD_URL}/ops/v1/people.{list,get,block,unblock}`, `plans.{set,clear}`, `devices.revoke` | Ops       | Accounts, plans, devices |
| `GET {OPS_URL}/internal/flag-decisions?userId=…`                                                     | Yui Cloud | Saved switches           |

`YUI_CLOUD_URL` is a bare `https` origin (no path, query or user). Without both `YUI_CLOUD_URL`
and `OPS_API_SECRET` (or with a secret shorter than 32 characters), ops names nobody, offers no
picker and the People section says the API is not linked; those `/ops/v1` routes are absent as a
consequence.

## Owner runbook (agents do not run these)

Run from `apps/ops`, logged in to the Cloudflare account that owns `askyui.app`.

1. **Cloudflare Access:** create a self-hosted application for host `ops.askyui.app` only (never
   `*.askyui.app`), with a policy allowing only the owner's email. Copy its AUD tag.
2. **D1:** run `bunx wrangler d1 create yui-ops` and replace the placeholder `database_id` in
   `apps/ops/wrangler.jsonc`. The deploy guard refuses the placeholder UUID until this is done.
   To move to another account later, create again and replace the id.
3. **GitHub `production` environment:** restrict it with deployment protection (allow `main` for
   automated `release-please.yml` `workflow_call` deploys, plus `ops-v*` tags for manual dispatches). `CLOUDFLARE_API_TOKEN` needs Workers Scripts Edit and D1 Edit
   permissions, and `CLOUDFLARE_ACCOUNT_ID` is required too. Add:
   - secrets: `OPS_BETTER_AUTH_SECRET` (a random 32+ character string; never the API's
     `BETTER_AUTH_SECRET`), `OPS_ACCESS_AUD`, `OPS_OPERATOR_EMAILS` (comma-separated operator
     emails);
   - vars: `OPS_BETTER_AUTH_URL=https://ops.askyui.app` (exact; a loopback URL is refused),
     `OPS_ACCESS_TEAM_DOMAIN=https://<team>.cloudflareaccess.com` (bare origin).
4. **The link to Yui Cloud, before releasing a version that uses it:**
   - Do not release it before Yui Cloud (`apps/cloud`) serves production; until then the panel
     works unlinked, and creating production feature grants before Convex account ids are live
     would point at the wrong ids.
   - Make one random 32+ character string for the link; it must differ from
     `OPS_BETTER_AUTH_SECRET`. Set it on Convex production as `OPS_API_SECRET` and set
     `OPS_URL=https://ops.askyui.app` there as well.
   - In the GitHub `production` environment add `CLOUD_OPS_API_SECRET` (secret, the same string)
     and `YUI_CLOUD_URL` (var, bare `https://<deployment>.convex.site`). Both must be set
     together; the deploy guard refuses one without the other.
   - In Cloudflare Access, add a Bypass policy for the single path
     `ops.askyui.app/internal/flag-decisions`. Nothing else under `/internal` may skip Access.
   - Recommended: a Cloudflare rate-limiting rule on `/internal/flag-decisions`, set well above
     Convex's egress traffic (a tripped rule reads as flags unavailable), or count only 401s if
     your plan can.
5. **Release ops:** merge the `ops` release PR or push an `ops-v*` tag and run `deploy-ops.yml`
   with it. The workflow verifies `verify:shared` and `verify:ops`, runs the config/secrets guard,
   applies `migrations/` to the remote D1, then deploys `yui-ops` with the secrets file.
6. **Verify:** `https://ops.askyui.app` opens the panel; a private window is stopped by Access;
   the Worker refuses a request without the Access JWT header; `/healthz` answers without one;
   `/internal/flag-decisions` answers 401 without the secret and the decisions with it.

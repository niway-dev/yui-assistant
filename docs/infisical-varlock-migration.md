# Infisical + varlock migration log

Running log of the migration described in
`docs/superpowers/specs/2026-09-16-infisical-varlock-migration-design.md`.
Each phase appends: what was done, exact commands, surprises/dead ends.

## Phase 1 — Foundations (2026-09-17)

- Pinned `varlock@1.19.0`, `@varlock/infisical-plugin@2.1.1`,
  `@varlock/cloudflare-integration@1.5.2` in the root bun `catalog` (looked up
  with `npm view <pkg> version`). Added `varlock` + `@varlock/infisical-plugin`
  to root `devDependencies`; `@varlock/cloudflare-integration` will be added
  per-app in later tasks (server-hono, web-hono) since it's only needed where
  Wrangler/Vite deploy Cloudflare Workers.
- `bun install` succeeded cleanly; `bunx varlock --version` → `1.19.0`.
- Wrote ADR 0014 (`docs/adr/0014-infisical-varlock-secrets.md`). Note: the
  plan's placeholder called this "ADR 0006" — the repo's ADRs actually go up to
  0013, so this migration is 0014. Corrected here for anyone reading the plan
  literally.
- Deprecated `packages/infra-env` in place: a comment in `src/index.ts` and a
  `description` field in `package.json`. Not deleted — kept until the
  migration is proven end-to-end.
- **Surprise found while reading `package.json` scripts** (not called out in
  the plan): the root `db:push` / `db:studio` / `db:generate` / `db:migrate`
  scripts also load `apps/server-hono/.env` via `dotenvx run -f
apps/server-hono/.env`. This is a fourth consumer of that `.env` file beyond
  the three the spec/plan listed (server-hono's own `env.ts`, plus the Vite
  client/server env modules in web-hono). Will need to switch these to
  `varlock run --` in Task 4 alongside `apps/server-hono`'s own scripts, or
  they'll silently break once `.env` is deleted.

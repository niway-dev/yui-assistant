# Infisical migration log (formerly Infisical + varlock)

Running log of the migration described in
`docs/superpowers/specs/2026-09-19-infisical-migration-design.md` (which
superseded the 2026-09-16 Infisical + varlock design — see Phase 2 below).
Each phase appends: what was done, exact commands, surprises/dead ends. The
file keeps its original name on purpose: the pivot is part of the story.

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

## Phase 2 — Pivot to Infisical-only (2026-09-19)

- The general-knowledge hub re-evaluated varlock against two real adoptions
  (this repo's Phase 1 and kaipu-record-monorepo's partial adoption) and set
  it aside as the default; the hub now has a standalone
  [Infisical playbook](https://github.com/csdev19/general-knowledge/blob/main/infra/infisical-secrets.md)
  and a [varlock evaluation](https://github.com/csdev19/general-knowledge/blob/main/infra/varlock-evaluation.md)
  recording why (existing zod schemas make the DSL a duplicate; the two
  Cloudflare Worker shapes need two different varlock integrations; the DSL's
  docs lag its releases). This repo follows the hub.
- Reverted from Phase 1: varlock packages removed from the root catalog and
  devDependencies (`bun install` confirmed `bun.lock` clean; stale
  `node_modules/varlock`, `node_modules/@varlock` and the `.bin` shim needed a
  manual `rm -rf` — `bun install` does not prune removed packages' leftovers).
- `packages/infra-env` un-deprecated: it is now the official runtime
  validation layer for Infisical-delivered values (description updated to say
  so). The Phase 1 deprecation comment is gone.
- Kept from Phase 1: this log, and ADR 0014 — rewritten to the Infisical-only
  decision as `docs/adr/0014-infisical-secrets.md` (git history holds the
  varlock draft). Spec and plan rewritten and renamed to
  `2026-09-19-infisical-migration-design.md` / `2026-09-19-infisical-migration.md`.
- Branch renamed `feat/infisical-varlock-migration` → `feat/infisical-migration`.
- Companion scope added from the hub's
  [ci-runner-cost playbook](https://github.com/csdev19/general-knowledge/blob/main/monorepos/ci-runner-cost.md):
  PR #49 (ci-desktop Linux gate before the macOS job) is the existing
  implementation of the split — to be checked for the platform-gated-skip trap
  and landed, not duplicated; `release-desktop.yml` is already at rung 5
  (release-only trigger) and gets a header annotation when Task 7 touches it;
  account-level spending limit + usage notifications are user actions in
  Task 8.

## Phase 3 — Tool doctor (2026-09-19)

- Added `scripts/setup-doctor.sh` + root `bun run setup` (checks and reports,
  never installs): bun presence + version floor from the `packageManager` pin,
  infisical CLI presence + version, and the access probe
  (`infisical secrets --env=dev --path=/database --silent`).
- Verified logged-out behavior: bun ok (1.4.2 ≥ 1.3.4), infisical CLI ok
  (0.43.132 — already installed on this machine, same version the hub playbook
  pins its behavioral notes to), access probe FAILs with the login
  instruction, exit code 1. Logged-in verification pending the Task 2 USER
  steps.

## Phase 4 — Scope narrowed to desktop; R2 distribution infra (2026-09-21)

- Product-owner decision: only the desktop app is real — the Hono apps have no
  live variables or deployments. Server/web/db tasks in the plan are marked
  DEFERRED (kept for when a server component exists). Active Infisical scope
  shrinks to folders `/signing` + `/cloudflare`.
- Distribution facts established by inspection, correcting two assumptions:
  - "rikchay" is not a repo with a pipeline to copy — it is another product's
    R2 bucket (`rikchay-bucket`, created 2026-09-19) in the same Cloudflare
    account. The reusable pipeline is kaipu's `release-desktop.yml`, which
    this repo's workflow already vendors.
  - "We only need the model available" splits in two (ADR-0012): model
    _weights_ are already available (in-app download from Hugging Face pinned
    revisions, sha256 from the committed catalogs — nothing to do); the
    _runtime executables_ (whisper-server, llama) are built locally today and
    need the own R2 channel with checksums before any external release.
    Added as Task 7b.
- Created `invisible-assistant-bucket` in R2 (`wrangler r2 bucket create`,
  account auth already present via OAuth). Public dev URL NOT enabled — the
  sandbox blocked the world-readable toggle, deliberately left to the owner:
  `bunx wrangler r2 bucket dev-url enable invisible-assistant-bucket`.
- GitHub side verified empty: no Environments, no repo/environment secrets —
  `release-desktop.yml` has never been runnable. Decision: skip creating
  GitHub Secrets entirely; go straight to OIDC + Infisical (`/signing`,
  `/cloudflare`), so the first release run doubles as the Task 7 verification
  gate. Kaipu's `publish.url` uses a custom domain bound to the bucket
  (`updates.kaipu.app`); ours can start on the r2.dev URL.

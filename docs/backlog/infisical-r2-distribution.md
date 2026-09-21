# Continue here: Infisical secrets + R2 distribution for the desktop app

> Self-sufficient continuation item (hub
> [backlog pattern](https://github.com/csdev19/general-knowledge/blob/main/conventions/backlog-pattern.md)).
> Written 2026-09-21 on branch `feat/infisical-migration`. Any machine with
> this branch checked out + the owner's Infisical/Cloudflare access can resume
> from here. Read `docs/infisical-varlock-migration.md` (the running log)
> first if anything below seems to contradict the tree — the log wins.

## Goal, in one line

Ship the desktop app as a downloadable, signed, notarized DMG (GitHub Release

- R2 `download/latest/`), with its secrets served by Infisical over OIDC — no
  GitHub Secrets ever created.

## State of the world (verified 2026-09-21)

| Thing               | State                                                                                                                                                                                                                               |
| ------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Design / plan / ADR | `docs/superpowers/specs/2026-09-19-infisical-migration-design.md`, `docs/superpowers/plans/2026-09-19-infisical-migration.md` (scope-narrowed banner on top), `docs/adr/0014-infisical-secrets.md` (proposed)                       |
| Scope               | Desktop only. All server-hono / web-hono / deploy / pr-integration tasks are DEFERRED in the plan, not deleted                                                                                                                      |
| Infisical project   | `invisible-assistant` exists (cloud); `github-actions` OIDC identity exists; **folders/tags/secrets NOT loaded yet**; `infisical init` NOT run (no `.infisical.json`)                                                               |
| Tool doctor         | `bun run setup` works: checks bun, infisical CLI (0.43.132), and dev-scope access (fails pre-login by design)                                                                                                                       |
| R2                  | Bucket `invisible-assistant-bucket` created. Public dev-url NOT enabled (sandbox refused the world-readable toggle). No R2 S3 token pair yet                                                                                        |
| GitHub              | No Environments, no secrets — verified empty. `release-desktop.yml` still reads `secrets.*` and has never been runnable                                                                                                             |
| CI cost             | PR #49 (Linux gate before macOS E2E) merged into main (`ae67436`); billing fixed; account guardrails (spending limit / notifications) status unconfirmed                                                                            |
| Models              | Weights: already fine (in-app download, Hugging Face pinned revisions, sha256 in committed catalogs). Runtime executables: still local-build only — own R2 channel is plan Task 7b, required before any external release (ADR-0012) |

## Owner checklist (blocks everything below)

1. `bunx wrangler r2 bucket dev-url enable invisible-assistant-bucket`
2. Cloudflare dashboard → R2 → Manage R2 API Tokens → create Access Key +
   Secret (a normal Cloudflare API token does NOT work for S3).
3. Infisical, env `prod`: folder `/signing` = `CSC_LINK` (base64 of the .p12),
   `CSC_KEY_PASSWORD`, `APPLE_API_KEY` (base64 of the .p8),
   `APPLE_API_KEY_ID`, `APPLE_API_ISSUER`; folder `/cloudflare` =
   `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `CLOUDFLARE_ACCOUNT_ID`.
   Tag them `desktop-signing` / `desktop-release`.
4. `infisical login` + `infisical init` at the repo root (commit the resulting
   `.infisical.json` — it is a project link, not a credential).
5. GitHub → Settings → Environments → create `production`, empty (exists only
   so the OIDC subject is `repo:csdev19/invisible-assistant:environment:production`).
6. Hand the agent the OIDC **Identity ID** and the Infisical **project slug**.

## Then the agent continues (plan Task 7 Step 3 onward)

1. Rewrite `.github/workflows/release-desktop.yml`: `id-token: write`,
   pinned `Infisical/secrets-action` (record the SHA) pulling `/signing` +
   `/cloudflare` from `prod`, base64→file decode steps unchanged, rung-5
   cost note in the header. Set repo vars
   `R2_UPDATES_BUCKET=invisible-assistant-bucket`, `PUBLISH_UPDATES=true`.
2. Update `apps/desktop/electron-builder.yml` `publish.url` (and
   `dev-app-update.yml`) to the bucket's public URL once step 1 of the owner
   checklist yields it.
3. Owner triggers `workflow_dispatch` (tuning run), then tags
   `desktop-v0.1.0`. Green run = DMGs downloadable; that run is also the
   Task 7 verification gate for the migration.
4. Task 7b: `release-runtimes` workflow — build the pinned upstream runtime
   binaries, emit `checksums.json`, upload to
   `s3://invisible-assistant-bucket/runtimes/<tag>/<arch>/`. The
   locator-side download-and-verify is separate app work; spec it before any
   external release.
5. Close out: ADR 0014 → accepted naming the green run; final log entry with
   the fresh-machine procedure; propose hub playbook updates
   (`general-knowledge/infra/infisical-secrets.md`) from anything learned.

## Fresh-machine bootstrap (today's honest version)

```bash
git clone <repo> && cd invisible-assistant && git checkout feat/infisical-migration
bun install
bun run setup          # doctor: expects infisical CLI; FAILs access pre-login
infisical login        # after the owner checklist is done
bun run setup          # now fully green
```

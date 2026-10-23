# ADR 0057 — Two release units, `desktop` and `web-api`, shipped from the release-please workflow

- **Status:** accepted (2026-10-19, owner decisions: "web-api release que sea explícito", "por tag
  como desktop", "no tenemos tantos minutos gratis … lo importante de hacer el GitHub Actions es el
  firmar y subir a R2"). Implemented on `feat/release-web-api`; no release has run yet.
- **Amended by:** [ADR 0062](0062-core-e2e-before-signing.md) (the core E2E runs before signing);
  [ADR 0063](0063-apps-named-by-role-workers-named-yui.md) (renamed apps and Workers);
  [ADR 0077](0077-three-release-units-each-verified-for-itself.md) (`web-api` split into `web` and
  `api`, each with its own release PR, tag and deploy workflow);
  [ADR 0078](0078-shared-package-changes-release-the-apps-that-bundle-them.md) (shared-package
  changes reach the releases of the apps that bundle them)
- **Date:** 2026-10-19
- **Amends:** [ADR 0021](0021-local-first-verification-with-cloud-release-gates.md) — decisions 5
  and 6 (the candidate tier on the release PR and its always-reporting required check) are
  superseded; decision 1 (a `verify` gate in every publishing workflow) stays.
  [ADR 0020](0020-ci-tiers-verify-on-pr-desktop-suite-on-main.md) — decision 4 (Desktop CI on every
  desktop push to `main`) is superseded: Desktop CI becomes manual.
- **Relates to:** [ADR 0055](0055-one-web-app-landing-and-dashboard-under-path.md) (one web app on
  `askyui.app`).

## Context

- `release-please.yml` covered only `apps/desktop` and had been paused since 2026-09-19. It failed
  on every run because the repository setting "Allow GitHub Actions to create and approve pull
  requests" is off.
- The web product (`apps/web-hono` and `apps/server-hono`) had no release at all.
  `deploy-production.yml` deployed on a push to a `production` branch that never existed, so it
  never ran. It also deployed the web Worker before the API Worker its `API_SERVICE` binding points
  at. And it uploaded the Cloudflare API token, the database URL and the auth secret into the web
  Worker, which reads none of them.
- **A tag created with the default `GITHUB_TOKEN` does not trigger other workflows.** GitHub
  blocks it to prevent recursive runs. So the documented chain "release-please tags
  `desktop-v*`, the tag triggers `release-desktop.yml`" could never have worked.
- **The repository is private, so Actions minutes are a budget.** Over the last 30 days the
  per-event workflows ran:

  | Workflow          | Runs | Wall-clock min | Note                             |
  | ----------------- | ---- | -------------- | -------------------------------- |
  | Release candidate | 187  | 137            | each run bills at least 1 minute |
  | Desktop CI        | 34   | 128            |                                  |
  | Cache cleanup     | 76   | 75             |                                  |

  The owner wants the minutes spent on what only the cloud can do: signing and notarising the
  desktop app, uploading it to R2, and deploying the web.

## Decision

1. **Two release units, each with one release PR from release-please.**
   - **`desktop`** is `apps/desktop`. It is tagged `desktop-v<version>`.
   - **`web-api`** is `apps/web-hono` (component `web-api`) plus `apps/server-hono` (component
     `api`), joined by the `linked-versions` plugin. They always ship together, at the same
     version, from a single PR titled with `web-api`. The tags are `web-api-v<version>` and
     `api-v<version>`. Both units start at `0.1.0`. `bootstrap-sha` is the `main` commit this was
     configured on, so the first changelogs start there instead of at the repository's first
     commit.
2. **Merging a release PR is how a release ships, and `release-please.yml` runs it.** When the
   action reports a created release, the same workflow calls `release-desktop.yml` or
   `deploy-web-api.yml` as a reusable workflow (`workflow_call`) and passes the tag. Neither has a
   `push: tags` trigger, since such a trigger would never fire. Both keep `workflow_dispatch` for a
   manual run.
3. **`deploy-web-api.yml` replaces `deploy-production.yml`.**
   - **Order:** it deploys the API Worker first, then builds and deploys the web Worker on the
     `askyui.app` custom domain, declared under `routes` in `apps/web-hono/wrangler.jsonc`.
   - **Configuration:** it comes from the GitHub Environment `production`. Each Worker gets only
     what it reads, uploaded with `wrangler deploy --secrets-file`. An optional value left empty is
     not uploaded.
   - **Schema:** database migrations stay a manual step (`bun run db:push`).
4. **Actions are rationed to the release boundary.**
   - **Kept:** `release-please.yml`, a short Linux job that is path-filtered to the three apps.
     `release-desktop.yml` (sign, notarise, upload to R2) and `deploy-web-api.yml` each keep their
     Linux `verify` job (ADR 0021 decision 1). It costs a few Linux minutes per release, and it
     stops a broken SHA before it spends macOS minutes at the 10x rate or reaches users.
   - **Retired:** `release-candidate.yml` (the candidate tier and its required check) and
     `cache-cleanup.yml`. The latter only cleaned caches that PR-triggered jobs created, and none
     remain.
   - **Manual only:** `ci-desktop.yml`, which is the one cloud run of the desktop E2E smoke.
   - **Unchanged:** `pr-validation.yml` was already manual. `pr-integration.yml` is path-filtered
     and off unless `RUN_INTEGRATION_TESTS` is set.
5. **The local `pre-push` hook (`bun run verify`) is the gate for everything before a release.**
   This was already ADR 0021 decision 3.

## Alternatives rejected

- **Separate `web` and `api` releases.** They deploy as one unit: the web Worker cannot work
  without the API behind its binding, and a mismatched pair is a broken site. Two release PRs would
  let one ship without the other.
- **One release-please package at the repository root, with `exclude-paths`.** It would mix the
  repository's own `package.json` and changelog with the product's, and it needs a growing list of
  exclusions. release-please 17 (the version `release-please-action@v4` runs) has no
  `additional-paths` option, which would have let one package watch two directories.
- **A personal access token or GitHub App token for release-please,** so that its tags trigger
  `on: push: tags`. That adds a long-lived credential to rotate, when calling the workflow from the
  same run needs none.
- **Keeping the candidate tier on release PRs.** It was the largest per-event cost. The `verify`
  job inside each release workflow still checks the exact SHA that ships, one step later.
- **Deploying on every push to `main`.** That would remove the explicit release step the owner
  asked for ("por tag como desktop").

## Consequences

- **A change that touches only `packages/*`** (for example `infra-auth`, `infra-email` or
  `i18n`) does not produce a release on its own, because release-please counts only commits that
  touch the unit's app directory. Such a change ships with the next commit that touches the app.
  To force a release, add `Release-As: x.y.z` to a commit that touches the app.
- **The ruleset "main release" (id 23978565)** requires the check `Release candidate verified`.
  That check no longer exists, so the requirement must be removed when this ADR's PR merges, or
  every later PR stays pending.
- **"Allow GitHub Actions to create and approve pull requests" must be on.**
- **Failures before the release PR now surface later:** on the release PR's merge run, or locally,
  instead of on the PR. A failing `verify` stops the publish job, but release-please has already
  created the tag and the GitHub Release. Fix forward with a patch release.
- **Desktop E2E smoke** runs in the cloud only when someone starts it.

## Non-goals

- Staging or preview environments. Only `production` exists.
- Automatic database migrations.
- Windows or Linux desktop builds.

## What would reopen this

- The repository becomes public, which makes standard runners free, so the per-PR checks could
  come back.
- More than two reverts in a month caused by failures that the retired per-PR or per-merge checks
  would have caught.
- The web and the API start needing different release cadences.

## Amendment (2026-10-20): the core E2E before signing

ADR-0062 adds one step to the desktop release: `e2e/app.spec.ts` runs against the build on the
macOS runner before signing. Desktop CI stays manual, and nothing here restores the candidate tier.

## Amendment (2026-10-20): renamed apps and Workers

ADR-0063 renames the `web-api` unit's apps: `apps/web-hono` → `apps/web` and `apps/server-hono` →
`apps/api`, with Workers `yui-web` and `yui-api`. The components (`web-api`, `api`) and their tags
are unchanged; only the package paths in the release-please files move. The deploy now writes an
`apps/web/.env` holding only `VITE_SERVER_URL` before the web build: the prerender runs in a local
Worker that reads its variables only from that file, never from the job's environment.

## Amendment (2026-10-22): shared-package changes no longer wait

The decision text says a shared-package change "ships with the next commit that touches the app".
That no longer holds: [ADR 0078](0078-shared-package-changes-release-the-apps-that-bundle-them.md)
adds a step that commits a releasable `fix(<app>)` or `feat(<app>)` for each app whose bundle a shared
package change reaches.

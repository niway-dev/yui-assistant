# ADR 0064 — Local `.env` files are generated from Infisical by one script and one config file

- **Status:** accepted (2026-10-20, owner request: "vamos a generar un .env desde Infisical, como
  hacemos en Kaipu … un script y un archivo de config que diga dónde van los .env"). Implemented
  on `feat/env-pull-infisical`; a real pull against the linked project wrote all three `dev` files
  on 2026-10-20. The apps have not been started on them yet.
- **Date:** 2026-10-20

## Context

Every developer filled `apps/api/.env` and `apps/web/.env` by hand from `.env.example`. A value
changed in one place drifted everywhere else, and a renamed app directory (ADR 0063) left the old
files behind, since git does not move ignored files. The owner already runs Infisical for Kaipu
and wrote the reusable contract in the hub:
[infisical-secrets.md](https://github.com/csdev19/general-knowledge/blob/main/infra/infisical-secrets.md).

## Decision

1. **Infisical is the source of local development values** (environment `dev`). The generated
   files are what `bun run dev:*`, Wrangler and the `db:*` scripts read; none of them calls
   Infisical, so an Infisical outage blocks a refresh, never a dev session.
2. **One config file, `env.config.json`, says where each file goes.** Each target is a file path,
   the Infisical tag naming its consumer, and the keys whose absence fails the pull. It also lists
   the folders to read, because `infisical export` reads one folder per call.
3. **One script, `scripts/env-pull.ts` (`bun run env:pull`), writes them.** It fetches every target
   before replacing any file, rejects a key found in two folders, checks the required keys, writes
   owner-only files with a "generated" header, keeps a hand-written file once as
   `<file>.before-env-pull`, and never prints a value.
4. **Folders by what a leak costs, tags named after the app that reads them.** Folders follow the
   hub's `infisical-secrets.md`: `/public`, `/database`, `/auth`, `/email`, `/cloudflare`,
   `/updates`, `/signing`. Tags follow the hub's `conventions/app-naming.md`: the app's name, the
   same as its Worker (`yui-api`, `yui-web`, `yui-desktop`), and a child after it only for a
   second consumer with a different authority (`yui-api-db`, `yui-api-deploy`,
   `yui-desktop-sign`, `yui-desktop-publish`). The environment is never part of a tag. Stage labels
   (`api-runtime`) were proposed first and rejected by the owner: they do not say which app a value
   goes to.
5. **Three local files:** `apps/api/.env` (`yui-api`), `apps/web/.env` (`yui-web`) and
   `packages/infra-db/.env` (`yui-api-db`), which the `db:*` scripts and the dev seed now read
   instead of the API's file. The key-by-key map is the documentation page
   `environment-variables.mdx`.
6. **Authored fresh from the hub contract**, in TypeScript. Kaipu's `scripts/env-pull.sh` was read
   for reference (ADR 0002 allows reading Kaipu) and not copied, so ADR 0005's per-package reuse
   approval does not apply.

## Alternatives rejected

- **`infisical run -- bun run dev`.** No file to generate, but Wrangler and the Cloudflare Vite
  plugin read `.env`, not the parent process (the prerender failure fixed in #216 is that rule), so
  the Workers would still see nothing.
- **Copying Kaipu's shell script.** Its target list is hard-coded in the script; the owner asked
  for a separate config. Reusing it would also need an ADR 0005 approval.
- **One unfiltered export into every file.** Hands the database credential to the web app, which
  needs one URL.
- **Stage tags (`api-runtime`, `web-runtime`, `database-tools`).** Taken from the hub's earlier
  examples; they name a stage, not the app, so a reader cannot tell where a value goes. The hub
  now recommends app names.
- **dotenvx-encrypted files committed to git.** A second source of truth beside Infisical, and the
  decryption key is one more secret to distribute.

## Consequences

- A new machine runs `infisical login`, then `bun run env:pull`. `.env.example` files stay as the
  documented list of names.
- Adding a variable means adding it in Infisical with its tag, and to `required` if the app cannot
  start without it. A new folder must be added to `folders`.
- The script accepts `--env` and `--only`, and the CLI reads `INFISICAL_TOKEN`, so CI could
  pull one file from `prod` with a machine identity. That is not done here.
- The app-naming standard also names the directories after the app (`apps/yui-api`,
  `apps/yui-web`, `apps/yui-desktop`). That reverses decision 1 of ADR 0063 ("directories say the
  role"), whose reopen condition is not met; the owner chose the standard anyway, to be applied
  later in its own change with a new ADR. Until then the tags already use the target names.
- The Worker names and these tags now share one name per app, so a value's tag says which Worker
  it ends up in.

## Non-goals

- Production. `deploy-web-api.yml` keeps reading GitHub's `production` Environment until an
  Infisical release path has run successfully (hub: do not remove GitHub secrets before that).
- The desktop's signing values (`apps/desktop/.env.signing`) and test-only values (`.env.test`).

## Reopen if

- Infisical stops being the owner's secrets store, or its CLI gains a recursive `export` with tag
  filters (then `folders` can go).
- A consumer needs values from more than one tag in one file.

# Session handoff

## Goal

Fix the failing web deploy pipeline "para que no tire esos issues", then: rename the apps after
the product (Yui), generate local `.env` files from Infisical, and fix what local testing exposed
in the desktop sign-in.

## Mode

code

## Where we stopped

- Last done: PR #221 (desktop sign-in fix) got a `/code-review` pass; 7 of 9 findings applied in
  `f28041b`, the 2 declined ones explained in a PR comment. `verify` green on that branch.
- Next: **resolve PR #221's merge conflict.** `main` got #222 ("drop the hand-kept ADR index"),
  which deletes `docs/adr/README.md`; PR #221 edits one row of it (ADR-0059's status). On branch
  `fix/desktop-duplicate-code-keeps-session`: `git merge origin/main`, resolve the modify/delete
  conflict by accepting the deletion (`git rm docs/adr/README.md` — this session's agent was not
  permitted to run it), commit, `bun run verify`, push. Then fix the PR body's Docs line that
  mentions the README row (the ADR-0059 Status line itself stays as changed).

## Decided

- Web deploy prerender gets `VITE_SERVER_URL` from a minimal `apps/web/.env` written in CI, not
  `CLOUDFLARE_INCLUDE_PROCESS_ENV=true` — the flag copies the whole job env (Cloudflare token
  included) into `dist/server/.dev.vars`. Shipped in #216. Settled; do not reopen.
- App naming standard (hub `conventions/app-naming.md`, hub PR #71, merged): one name per app,
  `<product>-<role>` (`yui-api`, `yui-web`, `yui-desktop`), for directory, package, Worker and
  Infisical tag; detail after the base (`yui-api-db`, `yui-desktop-sign`); never the env or the
  framework. Owner rejected stage labels like `api-runtime`. Settled.
- Workers are `yui-api` / `yui-web` (#216). Directories are still `apps/api` / `apps/web`; renaming
  them to `apps/yui-*` is wanted "later", in its own change with a new ADR (it reverses ADR 0063
  decision 1 — noted in ADR 0064). Settled as deferred.
- Local env comes from Infisical via `bun run env:pull` (`scripts/env-pull.ts` + `env.config.json`,
  #217, ADR 0064). Format is our own on purpose: Infisical Agent templates cannot filter by tag and
  need a machine identity per laptop. Settled.
- Resend stays unset in Infisical `dev` — local sign-in links print to the API console; no email
  credits spent locally. Owner's choice. Settled.
- Desktop fix (#221): a code that fails while the app was signed in **when it arrived** changes
  nothing (only logged). Declined review findings: skipping the exchange when signed in, and the
  "dead" sign-in-over-session branch — that path is documented and tested; a separate design
  question. Settled for this PR.

## Open

- Infisical `prod` is not cleaned: delete the 8 Kaipu leftovers (`MAIN_VITE_POSTHOG_HOST`,
  `MAIN_VITE_POSTHOG_KEY`, `MAIN_VITE_SERVER_URL`, `VITE_POSTHOG_HOST`, `VITE_POSTHOG_KEY`,
  `VITE_POSTHOG_PRODUCT`, `VITE_POSTHOG_SURFACE`, `VITE_VERSION_GATE_URL`); point
  `VITE_SERVER_URL` at `https://yui-api.cristiansotomayor-dev.workers.dev` (it holds Kaipu's);
  tag every prod secret (table: `apps/documentation/src/content/docs/environment-variables.mdx`);
  add `MAIN_VITE_WEB_URL` and `R2_UPDATES_BUCKET`. Owner does this in the UI: the `secret-guard`
  hook blocks `infisical secrets` commands. Not blocking: deploys still read GitHub.
- Is prod `CLOUDFLARE_API_TOKEN` shared with Kaipu? Unknown; a Yui-only token is recommended.
- Is the dev Google OAuth client (`1022302190593-…`) inherited from Kaipu? Unknown.
- Wiring the deploy workflows to Infisical (machine identity) — not started; keep GitHub secrets
  until a release has gone through the new path.
- First web-api deploy after the Worker rename: detach `askyui.app` from the old `web-hono` Worker
  if it holds it, deploy (`Deploy web-api` from `main`, or the next feat/fix release), then delete
  Workers `web-hono` and `server-hono-api` by hand. Not done.
- Not verified live: the #221 fix in the browser flow (sign in from `bun run dev:desktop`, click
  "Open Yui" after the app already opened — the app must stay signed in).
- Owner's machine: a packaged `Yui.app` in
  `invisible-assistant-update/apps/desktop/dist/mac-arm64/` claims `yui:` in LaunchServices and can
  catch deep links meant for the dev app; owner may delete that `dist`. Old dirs
  `apps/web-hono` / `apps/server-hono` (ignored files only) can be deleted once sign-in is
  confirmed. `stash@{0}` in the main checkout (bun.lock bumps already on main) can be dropped.

## State

- Branch `wip/yui-env-and-sign-in` (this handoff only), PR: see the draft PR this file is the body
  of.
- Work PRs: #216 merged, #217 merged, hub #71 merged, **#221 open and CONFLICTING** (see Next).
- Committed on this branch: this file, plus copies of the owner's previously untracked
  `docs/audits/` (2026-10-17/19 audits and test ledgers),
  `docs/backlog/2026-10-17-release-priorities.md` and
  `docs/specs/2026-10-16-home-v2-prototype-review.md`, formatted by oxfmt so `verify` passes. They
  were untracked in the main checkout before this session and are unrelated to it; they ride along
  so nothing is lost on another machine. The originals are still untracked in the main checkout.
- Uncommitted at park time: nothing in this work. The main checkout is on the owner's own branch
  `feat/desktop-visible-mode-redesign` and was not touched.

## For the agent

- Original request, verbatim: "otro error e nel pipeline como podemos arreglar todo. para que no
  tire esos issues" (then: rename apps "para que sepamos qué hace cada una y que tenga el nombre del
  producto yui assistant"; "vamos a generar un .env desde infisical como hacemos en kaipu";
  "arreglalo! vamos a tirarle code reviews cuando terminemos"; "documenta todo y cierra").
- Files in play: `apps/desktop/src/main/account/yui-account-adapter.ts` (+ `.test.ts`),
  `apps/desktop/src/main/account/account-service.ts`, `docs/adr/0059-…md`,
  `apps/documentation/src/content/docs/desktop/flow/{onboarding,settings}.mdx`,
  `apps/documentation/src/content/docs/features/account-and-sign-in.mdx`, `env.config.json`,
  `scripts/env-pull.ts`, `.github/workflows/deploy-web-api.yml`.
- Check command: `bun run verify` — result at park time: exit 0 on this branch (lint, oxfmt,
  package builds, check-types, all workspace tests incl. desktop 188 files, `bun test ./scripts/`).
  On #221's branch: exit 0 before the conflict appeared.
- Conventions to keep: never print a secret value — Infisical checks go through
  `--output-file` into a private temp dir and print only key names / yes-no facts; the
  `secret-guard` hook blocks commands naming `.env` or `infisical secrets`. Work in worktrees, not
  in the main checkout (it runs the owner's live app). Infisical tags follow the app-naming
  standard. Durable artifacts in English; chat in Spanish.

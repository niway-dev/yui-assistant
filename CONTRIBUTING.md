# Contributing to Yui

Yui is maintained by **Cristian Sotomayor ([@csdev19](https://github.com/csdev19))**,
its author and lead maintainer, and published by **Niway S.A.C.** under
[AGPL-3.0-only](LICENSE). It is a small project handled on a best-effort basis: there is no
response-time promise, payment or roadmap commitment. The roadmap is the maintainer's.

Pull requests from outside contributors are welcome. A bug report, crash report, feature request
or question starts in [issues](https://github.com/csdev19/invisible-assistant/issues); report a
security vulnerability privately, never in a public issue, as [SECURITY.md](SECURITY.md)
explains.

## Before you write code

- **Pick an issue and comment to claim it.** Start from the
  [good first issue](https://github.com/csdev19/invisible-assistant/issues?q=is%3Aissue%20is%3Aopen%20label%3A%22good%20first%20issue%22)
  or [help wanted](https://github.com/csdev19/invisible-assistant/issues?q=is%3Aissue%20is%3Aopen%20label%3A%22help%20wanted%22)
  list, and say on the issue that you are working on it so two people do not write the same
  change.
- **Open an issue first for anything beyond a typo.** A bug report, feature request or
  documentation fix that is more than a typo gets an issue before code, so the behaviour can be
  agreed first.
- **Larger features need agreement before any code.** Comment on an existing issue or open one
  describing the problem; do not write a large change before the maintainer has agreed it is
  wanted.
- **One behaviour per pull request.** Refactors travel separately.
- **No dependency changes without an issue.** A new or upgraded dependency needs its own issue.
- **Say whether an AI tool wrote part of the change, and confirm you ran it.** An undisclosed
  generated pull request is closed.
- **A person must be behind every pull request.** AI tools are fine as help: you choose the
  issue, read and run the change, and answer review in your own words. A pull request that
  appears to come from an autonomous agent or a bulk-submission account, or that is low-effort
  generated code, is closed without a detailed review, even if it is disclosed and its checks
  pass. The maintainer decides, and can be wrong: if you are a person and yours was closed,
  comment on it, say how you tested the change, and it will be looked at again.
- English for code, commits, pull requests and docs. Commit messages follow
  [Conventional Commits](https://www.conventionalcommits.org/), because release-please derives
  versions from them.

## Quickstart for your first pull request

1. **Fork the repository and branch from the current `main`.** You need Git and
   [Bun](https://bun.sh) 1.5.0 or later (the version CI pins); an older one stops with a
   message asking for `bun upgrade`.

   ```sh
   git clone https://github.com/<you>/invisible-assistant.git
   cd invisible-assistant
   git remote add upstream https://github.com/csdev19/invisible-assistant.git
   git fetch upstream
   git switch -c fix/short-name upstream/main
   ```

2. **Install dependencies and check your tools.** No Infisical account and no `.env` file are
   needed for the checks:

   ```sh
   bun install
   bun run verify:shared
   ```

   To work on the desktop app you need macOS on Apple Silicon, Homebrew and the local engines;
   the full steps are in [`apps/desktop/README.md`](apps/desktop/README.md). The development
   app reads its optional build-time settings from a copy of its example file:

   ```sh
   cp apps/desktop/.env.example apps/desktop/.env
   ```

   Then start the desktop app from its own folder (`bun run dev` at the repository root starts
   every app and needs all their `.env` files):

   ```sh
   cd apps/desktop && bun run dev
   ```

   Run `cd ../..` to return to the root. The web and API apps also ship a `.env.example`
   listing the values they read; those templates need your own database and secrets filled in.
   `packages/infra-db/.env` has none: the database scripts and database-backed integration
   suites need your own `DATABASE_URL` there. The [README](README.md#run-it-from-source) covers
   the same desktop setup.

3. **Run the nearest test.** Most changes have a test file next to the code. Run the closest
   test file from the app or package that owns it, for example:

   ```sh
   cd apps/web
   bun run test -- src/components/legal/__tests__/legal-pages.test.tsx
   ```

   In `apps/desktop`, use `bun test <path>` for main-process files and
   `bun run test:dom <path>` for files under `src/renderer`.

   `bun run test` without a path runs that package's whole suite. `bun run test` from the
   repository root runs every package's tests.

4. **Run the pre-push commands.** Return to the repository root (`cd ../..` from `apps/web`
   above). The pre-push hook runs `bun run verify:changed`, which runs the shared checks and
   builds, then type-checks and tests the workspaces the branch changed; run it yourself before
   pushing so a failure does not surprise you:

   ```sh
   bun run verify:changed
   ```

   It runs `bun run verify:shared` first — lint, formatting check, script tests and the
   docs registry check — then builds the `@invisible-assistant/*` workspace packages. If
   formatting fails, `bun run format` rewrites the files. `bun run verify` is the full local
   definition of verified — shared checks, package builds, type checks and all tests — and
   needs no `.env` either.

5. **Open the pull request.** Push your branch to your fork:

   ```sh
   git push -u origin fix/short-name
   ```

   Then open a pull request against `main` of `csdev19/invisible-assistant` from GitHub's
   compare page for your fork. Fill in the template: describe the change, and answer the
   required **Docs** section (which page, feature doc or spec it updates, or why N/A). The repository's
   `CLAUDE.md` explains the documentation rules. Say whether an AI tool wrote part of the change
   and that you ran it, and include evidence: screenshots, command output or steps that prove
   each claim.

   Workflow runs from a fork, including the first, wait for the maintainer's approval
   (**Approve and run**) before they start. Once approved, GitHub Actions runs the security
   gate on the changed files and the PR validation checks (lint, format, script tests, builds,
   type checks and tests). Fork runs get no secrets, no write token and no deployment
   environment. The maintainer reviews fork pull requests. The security gate scans the changed
   files, but a fork pull request can edit the workflow that judges it, so the maintainer reads
   the diff — especially `.github/**`, `scripts/**`, `package.json`, `bun.lock`, `patches/**`
   and test configs — before approving a run and before merging.

6. **Sign the Contributor License Agreement.** On your first pull request, add the sentence
   under [How to sign](CLA.md#how-to-sign) in [CLA.md](CLA.md) as a comment, with your GitHub
   username. You keep the copyright to your work; Niway gets a license broad enough to keep the
   whole project under one publisher, including the right to change its license later. Once is
   enough for that pull request and every later one. Without it a pull request is not merged.
   The same applies to code pasted into an issue: it is read as part of the report and merged
   only once its author has signed.

## Forks

Forks are welcome — that is what the license is for. Under AGPL-3.0, if you run a modified
version as a network service, you must offer its source to its users. A fork you distribute
uses its own name and icon: the license covers the code, not the Yui name or logo
([TRADEMARKS.md](TRADEMARKS.md)).

## Clean-room rule

Anyone touching code must respect the [clean-room invariant](docs/architecture.md): the desktop
app is an independent implementation. Do not copy, translate or port code from
`cheating-daddy-cris` or `sohzm/cheating-daddy` (GPL-3.0), and do not read their source while
working on this repository. The provenance record is in
[`docs/provenance-ledger.md`](docs/provenance-ledger.md).

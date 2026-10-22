# invisible-assistant

A Client-Server Hono + oRPC (apps/web + apps/api) monorepo, scaffolded from monorepo-template — DDD + Hexagonal
Architecture, TypeScript, Bun, and Turborepo.

## Getting Started

```bash
bun install                                # also installs the lefthook git hooks (and unsets husky's old core.hooksPath)
bun run --cwd apps/desktop setup:electron  # the Electron binary (no postinstall downloads it)
# copy each app's .env.example -> .env (or .dev.vars) and fill it in
bun run db:push
bun run dev
```

## Apps

- `apps/web`
- `apps/api`
- `apps/documentation`
- `apps/desktop`

Shared packages live in `packages/`: application, config, domain, i18n, infra-auth, infra-cloudflare, infra-db, infra-env, tokens, web-ui.

## Scripts

- `bun run dev` — start the app(s) in development
- `bun run build` — build for production
- `bun run check-types` — typecheck · `bun run test` — tests
- `bun run lint` / `bun run format` — lint / format
- `bun run verify` — every check on every workspace (lint, format, package build, check-types, tests) · `bun run verify:changed` — the repo-wide checks plus types and tests for what changed vs `origin/main`; pre-push runs it · `bun run verify:web` / `verify:api` / `verify:desktop` — one app and its packages; the release gates run them ([ADR-0077](docs/adr/0077-three-release-units-each-verified-for-itself.md))
- `bun run db:push` / `db:studio` / `db:generate` / `db:migrate` — database

## Architecture

DDD + Hexagonal, layer-first packages. The dependency rule is strict:
`domain <- application <- infra-*`, and only apps wire them together. See
`CLAUDE.md` and `.claude/architecture.md`.

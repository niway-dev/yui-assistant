# invisible-assistant

A Client-Server Hono + oRPC (apps/web-hono + apps/server-hono) monorepo, scaffolded from monorepo-template — DDD + Hexagonal
Architecture, TypeScript, Bun, and Turborepo.

## Getting Started

```bash
bun install                                # also installs the lefthook git hooks
# existing clone from before ADR-0020: git config --unset core.hooksPath && bun install
bun run --cwd apps/desktop setup:electron  # the Electron binary (no postinstall downloads it)
# copy each app's .env.example -> .env (or .dev.vars) and fill it in
bun run db:push
bun run dev
```

## Apps

- `apps/web-hono`
- `apps/server-hono`
- `apps/documentation`
- `apps/desktop`

Shared packages live in `packages/`: application, config, domain, i18n, infra-auth, infra-cloudflare, infra-db, infra-env, tokens, web-ui.

## Scripts

- `bun run dev` — start the app(s) in development
- `bun run build` — build for production
- `bun run check-types` — typecheck · `bun run test` — tests
- `bun run lint` / `bun run format` — lint / format
- `bun run verify` — the one gate (lint + format check + package build + check-types); pre-push and PR CI run it · `bun run test:affected` — tests for what changed vs `origin/main`
- `bun run db:push` / `db:studio` / `db:generate` / `db:migrate` — database

## Architecture

DDD + Hexagonal, layer-first packages. The dependency rule is strict:
`domain <- application <- infra-*`, and only apps wire them together. See
`CLAUDE.md` and `.claude/architecture.md`.

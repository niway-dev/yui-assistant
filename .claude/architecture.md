# Architecture Context

A **Client-Server Hono + oRPC (apps/web-hono + apps/server-hono)** project (DDD + Hexagonal Architecture), scaffolded from monorepo-template.

> The general architecture knowledge (DDD + hexagonal, bounded contexts, repository pattern, Result
> types, dependency injection, schema-driven validation) lives in the
> [general-knowledge hub](https://github.com/csdev19/general-knowledge) — start at
> [architecture/](https://github.com/csdev19/general-knowledge/blob/main/architecture/README.md).
> This file only maps what is specific to _this project_.

## Shared packages (layer-first)

- `domain/` — Pure: Zod schemas, types, constants, repository interfaces (leaf, no deps)
- `application/` — Use cases (depend only on domain interfaces)
- `infra-db/` — Drizzle schemas, repositories, mappers, Neon client
- `infra-auth/` — Better Auth base config
- `infra-cloudflare/` — Service Binding fetch + proxy handler (client-server patterns)
- `infra-env/` — Zod env schemas (one per app)
- `web-ui/` — Shared React UI (shadcn/ui, Tailwind) — exports built dist/
- `i18n/` — Message catalogs + React provider; the non-React core export serves email, push and the Electron main process
- `tokens/` — Design tokens: one TS source generating the prefixed (web) and unprefixed (desktop) stylesheets
- `config/` — Shared tsconfig

**Dependency rule (strict):** `domain <- application <- infra-*`; only apps wire them together.
`domain` is a leaf, so importing it can never transitively pull in server code. The desktop app's
renderer never touches Node — everything crosses the preload bridge to the main process, which is
the second adapter of `ITodoRepository` (on-device SQLite, running the same `application` use cases
the server does).

## Apps

- `apps/web-hono`
- `apps/server-hono`
- `apps/documentation`
- `apps/desktop`

See the [monorepo structure](https://github.com/csdev19/general-knowledge/blob/main/monorepos/monorepo-structure.md)
doc in the hub for the workspace / Turbo / catalog layout.

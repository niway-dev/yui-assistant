# AI Assistant Context — invisible-assistant

Working notes for this project. The reusable patterns (auth, data loading, caching) live in the
[general-knowledge hub](https://github.com/csdev19/general-knowledge) — link out, don't re-document.

## Auth

The web app (`apps/web-hono`) proxies `/api/auth/*` to the API Worker (`apps/server-hono`) —
same-origin cookies on Cloudflare Workers via Service Bindings. Better Auth runs in the API app;
the web app has no local auth instance. See
[api/](https://github.com/csdev19/general-knowledge/blob/main/api/README.md) and the
[hono recipe](https://github.com/csdev19/general-knowledge/blob/main/stacks/fullstack-hono-orpc.md).
The desktop app (`apps/desktop`) is local-first and does not go through this proxy — see
`.claude/architecture.md`.

## Data loading

The TanStack Query server pre-loading pattern (route `loader` + `queryClient.ensureQueryData` sharing
a `queryOptions` factory with the component hook, `keepPreviousData`, `invalidateQueries` on
mutations) is used by `apps/web-hono`. Full write-up:
[web/data-loading](https://github.com/csdev19/general-knowledge/blob/main/web/data-loading.md).

## Conventions

- **Protected routes:** create under `src/routes/_authenticated/`; session is guaranteed by the
  parent `beforeLoad`. Call `router.invalidate()` after session changes so the root `beforeLoad`
  re-runs.
- **Domain is the source of truth:** Zod schemas/types live in `packages/domain/` and are reused by
  backend validation, client forms, and (Convex pattern) Convex functions.

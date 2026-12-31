# Hiring Tool Server

## Setup

```
bun install
```

Put local values in a git-ignored `.env` file in this folder. `.env.schema` lists every variable and
says which are required. Never create a `.dev.vars` file: Varlock refuses it.

`RESEND_API_KEY` and `AUTH_EMAIL_FROM` send the sign-in email (ADR-0056). A deployed Worker (a
`BETTER_AUTH_URL` that is not localhost) without them refuses to send, so sign-in returns an error.

## Run the server

```
bun run dev
```

## Deploy the server

No workflow deploys this Worker: it is the legacy rollback target. Do not run `bun run deploy` from
a machine, because it can replace the production values with a local `.env`. If a rollback needs a
changed API, follow "Cutover and rollback" in `docs/features/cloud-backend.md`.

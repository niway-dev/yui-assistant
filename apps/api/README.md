# Hiring Tool Server

## Setup

```
bun install
```

We have to create a `.dev.vars` file in the root of the project.

```
cp .dev.vars-example .dev.vars
```

If we want to deploy to Cloudflare Workers from local machine, we have to set up the environment variables.

```
wrangler secret put DATABASE_URL
wrangler secret put BETTER_AUTH_SECRET
wrangler secret put BETTER_AUTH_URL
wrangler secret put RESEND_API_KEY
wrangler secret put AUTH_EMAIL_FROM   # Yui <no-reply-yui@updates.niway.dev>
```

`RESEND_API_KEY` and `AUTH_EMAIL_FROM` send the sign-in email (ADR-0056). A deployed Worker (a
`BETTER_AUTH_URL` that is not localhost) without them refuses to send, so sign-in returns an error.

## Run the server

```
bun run dev
```

## Deploy the server

```
bun run deploy
```

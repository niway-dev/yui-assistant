import "@varlock/cloudflare-integration/init";

import { Hono } from "hono";
import { cors } from "hono/cors";
import { OpenAPIHandler } from "@orpc/openapi/fetch";
import { DESKTOP_TRUSTED_ORIGIN } from "@invisible-assistant/infra-auth";
import { env } from "./env";
import { auth } from "./lib/auth";
import { appRouter } from "./router";
import { csrfGuard } from "./security/csrf";
import { authEmailRateLimit, type RateLimiter } from "./security/rate-limit";

type Bindings = {
  AUTH_EMAIL_IP_LIMITER?: RateLimiter;
  AUTH_EMAIL_TARGET_LIMITER?: RateLimiter;
};

const app = new Hono<{ Bindings: Bindings }>();

// CORS only needed for mobile apps — web requests come through
// the web Worker proxy via Service Bindings (same-origin, no CORS needed)
app.use(
  "*",
  cors({
    origin: ["exp://", "mobile://", "exp://*"],
    allowMethods: ["GET", "POST", "PUT", "DELETE", "OPTIONS", "PATCH"],
    allowHeaders: ["Content-Type", "Authorization", "Cookie"],
    credentials: true,
    maxAge: 86400,
  }),
);

// Unauthenticated email-sending endpoints: per-IP and per-address limits (Workers Rate Limiting).
app.use(
  "/api/auth/*",
  authEmailRateLimit((c) => ({
    byIp: c.env?.AUTH_EMAIL_IP_LIMITER,
    byEmail: c.env?.AUTH_EMAIL_TARGET_LIMITER,
  })),
);

// The session cookie is SameSite=None, so state-changing /api/v1 calls must come from a trusted
// origin or carry a bearer token (the desktop).
app.use(
  "/api/v1/*",
  csrfGuard(() => [...env.CORS_ORIGIN, DESKTOP_TRUSTED_ORIGIN]),
);

// Better Auth handler
app.on(["GET", "POST"], "/api/auth/*", (c) => auth.handler(c.req.raw));

// Health endpoint
app.get("/api/v1/health", (c) =>
  c.json({ status: "healthy", timestamp: new Date().toISOString() }),
);

// oRPC OpenAPIHandler — REST-style URLs at /api/v1/*
const openAPIHandler = new OpenAPIHandler(appRouter);

app.all("/api/v1/*", async (c) => {
  const { matched, response } = await openAPIHandler.handle(c.req.raw, {
    prefix: "/api/v1",
    context: { headers: c.req.raw.headers },
  });

  if (matched) return response;
  return c.notFound();
});

export default app;

import { Hono } from "hono";
import { describe, expect, it } from "vitest";
import { authEmailRateLimit, isEmailSendingAuthRequest, type RateLimiter } from "./rate-limit";

function limiter(allow: boolean, keys: string[]): RateLimiter {
  return {
    async limit({ key }) {
      keys.push(key);
      return { success: allow };
    },
  };
}

function build(byIp?: RateLimiter, byEmail?: RateLimiter) {
  const app = new Hono();
  app.use(
    "/api/auth/*",
    authEmailRateLimit(() => ({ byIp, byEmail })),
  );
  app.post("/api/auth/*", async (c) => c.json({ body: await c.req.json() }));
  return app;
}

const post = (app: Hono, path: string, email = "A@Example.com") =>
  app.request(path, {
    method: "POST",
    headers: { "content-type": "application/json", "cf-connecting-ip": "1.2.3.4" },
    body: JSON.stringify({ email }),
  });

describe("authEmailRateLimit", () => {
  it("covers the magic-link path and the other email-sending paths, POST only", () => {
    expect(isEmailSendingAuthRequest("POST", "/api/auth/sign-in/magic-link")).toBe(true);
    expect(isEmailSendingAuthRequest("POST", "/api/auth/send-verification-email/")).toBe(true);
    expect(isEmailSendingAuthRequest("GET", "/api/auth/sign-in/magic-link")).toBe(false);
    expect(isEmailSendingAuthRequest("POST", "/api/auth/get-session")).toBe(false);
  });

  it("returns 429 when the IP limit is exceeded", async () => {
    const res = await post(build(limiter(false, [])), "/api/auth/sign-in/magic-link");
    expect(res.status).toBe(429);
    expect(res.headers.get("retry-after")).toBe("60");
  });

  it("returns 429 on the per-email cooldown, keyed by the lowercased address", async () => {
    const keys: string[] = [];
    const res = await post(
      build(limiter(true, []), limiter(false, keys)),
      "/api/auth/sign-in/magic-link",
    );
    expect(res.status).toBe(429);
    expect(keys).toEqual(["a@example.com"]);
  });

  it("passes through, with the body still readable, when under the limits", async () => {
    const res = await post(
      build(limiter(true, []), limiter(true, [])),
      "/api/auth/sign-in/magic-link",
    );
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ body: { email: "A@Example.com" } });
  });

  it("does not touch other auth paths, and passes when no binding exists", async () => {
    const keys: string[] = [];
    expect((await post(build(limiter(false, keys)), "/api/auth/get-session")).status).toBe(200);
    expect(keys).toEqual([]);
    expect((await post(build(), "/api/auth/sign-in/magic-link")).status).toBe(200);
  });

  it("ignores a spoofed x-forwarded-for: no IP key, so no IP limit", async () => {
    const keys: string[] = [];
    const app = build(limiter(false, keys));
    const res = await app.request("/api/auth/sign-in/magic-link", {
      method: "POST",
      headers: { "content-type": "application/json", "x-forwarded-for": "9.9.9.9" },
      body: JSON.stringify({ email: "a@example.com" }),
    });
    expect(res.status).toBe(200);
    expect(keys).toEqual([]);
  });
});

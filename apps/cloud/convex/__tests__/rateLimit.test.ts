import { describe, expect, it, vi } from "vitest";

import { internal } from "../_generated/api";
import {
  AUTH_EMAIL_IP_LIMIT,
  AUTH_EMAIL_TARGET_LIMIT,
  authPath,
  clientAddress,
  EMAIL_SENDING_AUTH_PATHS,
  emailRateLimitKey,
  ipRateLimitKey,
  isEmailSendingAuthRequest,
  targetEmail,
} from "../lib/authRateLimit";
import {
  browser,
  deployment,
  EMAIL_ENV,
  network,
  requestMagicLink,
  setupTestDeployment,
  type Deployment,
} from "../../tests/helpers";

setupTestDeployment(EMAIL_ENV);

describe("auth email rate limits", () => {
  it("preserves Yui's limits: 5 per minute per IP and 1 per minute per email", () => {
    expect(AUTH_EMAIL_IP_LIMIT).toEqual({ windowMs: 60_000, max: 5 });
    expect(AUTH_EMAIL_TARGET_LIMIT).toEqual({ windowMs: 60_000, max: 1 });
  });

  it("recognizes the email-sending auth paths, POST only", () => {
    expect(EMAIL_SENDING_AUTH_PATHS).toContain("/sign-in/magic-link");
    expect(isEmailSendingAuthRequest("POST", "/api/auth/sign-in/magic-link")).toBe(true);
    expect(isEmailSendingAuthRequest("POST", "/sign-in/magic-link/")).toBe(true);
    expect(isEmailSendingAuthRequest("POST", "/api/auth/sign-in/magic-link/")).toBe(true);
    expect(isEmailSendingAuthRequest("GET", "/api/auth/sign-in/magic-link")).toBe(false);
    expect(isEmailSendingAuthRequest("POST", "/api/auth/get-session")).toBe(false);
    expect(authPath("https://askyui.app/api/auth//sign-in//magic-link/")).toBe(
      "/sign-in/magic-link",
    );
  });

  it("hashes keys and never reads x-forwarded-for", async () => {
    const headers = new Headers({
      "x-yui-client-ip": "203.0.113.10",
      "x-forwarded-for": "9.9.9.9",
    });
    expect(clientAddress(headers)).toBe("203.0.113.10");
    expect(clientAddress(new Headers({ "x-forwarded-for": "9.9.9.9" }))).toBe("unknown");
    const ipKey = await ipRateLimitKey(headers);
    const emailKey = await emailRateLimitKey(" Ada@Example.com ");
    expect(ipKey).toMatch(/^auth-email:ip:[0-9a-f]{64}$/);
    expect(emailKey).toMatch(/^auth-email:target:[0-9a-f]{64}$/);
    expect(ipKey).not.toContain("203.0.113.10");
    expect(emailKey).not.toContain("ada@example.com");
  });

  it("reads a trimmed, lowercased target email and ignores a missing or blank one", async () => {
    const request = (body: unknown) =>
      new Request("https://askyui.app/api/auth/sign-in/magic-link", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      });
    expect(await targetEmail(request({ email: " Ada@Example.com " }))).toBe("ada@example.com");
    expect(await targetEmail(request({ email: "   " }))).toBeNull();
    expect(await targetEmail(request({}))).toBeNull();
  });

  it("limits each IP to 5 email requests per minute across the route", async () => {
    const t = deployment();
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-30T12:00:00Z") });
    const client = browser(t, "203.0.113.10");

    for (let index = 0; index < 5; index++) {
      await requestMagicLink(t, `user-${index}@example.com`, { browser: client });
    }
    expect(network.emails).toHaveLength(5);

    const refused = await client.call("/sign-in/magic-link", {
      body: { email: "user-5@example.com", callbackURL: "/dashboard" },
    });
    expect(refused.status).toBe(429);
    expect(refused.headers.get("retry-after")).toBe("60");
    expect(await refused.json()).toMatchObject({ code: "RATE_LIMITED" });
    expect(network.emails).toHaveLength(5);

    // Another client IP has its own bucket.
    const other = await browser(t, "203.0.113.11").call("/sign-in/magic-link", {
      body: { email: "user-6@example.com", callbackURL: "/dashboard" },
    });
    expect(other.status).toBe(200);

    // The window resets after a minute.
    vi.setSystemTime(Date.now() + 60_000);
    const afterWindow = await client.call("/sign-in/magic-link", {
      body: { email: "user-7@example.com", callbackURL: "/dashboard" },
    });
    expect(afterWindow.status).toBe(200);
  });

  it("limits each target email to one request per minute, across IPs and case", async () => {
    const t = deployment();
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-30T12:00:00Z") });

    await requestMagicLink(t, "Ada@Example.com", {
      browser: browser(t, "192.0.2.1"),
    });
    expect(network.emails).toHaveLength(1);

    const refused = await browser(t, "192.0.2.2").call("/sign-in/magic-link", {
      body: { email: "ada@example.com", callbackURL: "/dashboard" },
    });
    expect(refused.status).toBe(429);
    expect(refused.headers.get("retry-after")).toBe("60");
    expect(network.emails).toHaveLength(1);

    vi.setSystemTime(Date.now() + 60_000);
    const afterCooldown = await browser(t, "192.0.2.2").call("/sign-in/magic-link", {
      body: { email: "ada@example.com", callbackURL: "/dashboard" },
    });
    expect(afterCooldown.status).toBe(200);
    expect(network.emails).toHaveLength(2);
  });

  it("does not let a spoofed x-forwarded-for hop open a new IP window", async () => {
    const t = deployment();
    const attempt = (forwarded: string, email: string) =>
      browser(t, "203.0.113.20").call("/sign-in/magic-link", {
        headers: { "x-forwarded-for": forwarded },
        body: { email, callbackURL: "/dashboard" },
      });

    for (let index = 0; index < 5; index++) {
      expect((await attempt(`192.0.2.${index}`, `spoof-${index}@example.com`)).status).toBe(200);
    }
    expect((await attempt("192.0.2.99", "spoof-99@example.com")).status).toBe(429);
  });

  it("stores only hashed keys and prunes expired rows", async () => {
    const t: Deployment = deployment();
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-30T12:00:00Z") });
    await requestMagicLink(t, "ada@example.com", {
      browser: browser(t, "203.0.113.30"),
    });

    const rows = () => t.run((ctx) => ctx.db.query("rateLimits").collect());
    const stored = await rows();
    expect(stored.length).toBeGreaterThan(0);
    const serialized = JSON.stringify(stored);
    expect(serialized).not.toContain("203.0.113.30");
    expect(serialized).not.toContain("ada@example.com");
    expect(stored.every((row) => /^auth-email:(ip|target):[0-9a-f]{64}$/.test(row.key))).toBe(true);

    await t.mutation(internal.rateLimits.pruneExpired, {});
    expect(await rows()).toHaveLength(stored.length);

    vi.setSystemTime(Date.now() + 60_001);
    await t.mutation(internal.rateLimits.pruneExpired, {});
    expect(await rows()).toHaveLength(0);
  });
});

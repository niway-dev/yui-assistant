import { describe, expect, it } from "vitest";

import {
  forwardedClientIp,
  PROXY_SECRET_HEADER,
  TRUSTED_CLIENT_IP_HEADER,
  verifyProxySecret,
} from "../lib/proxyAuth";
import { browser, deployment, PROXY_SECRET, setupTestDeployment } from "../../tests/helpers";

setupTestDeployment();

describe("PROXY_SECRET guard", () => {
  it("compares the shared secret and refuses a missing or wrong one", async () => {
    const headers = (value?: string) =>
      new Headers(value === undefined ? {} : { [PROXY_SECRET_HEADER]: value });
    expect(await verifyProxySecret(headers(PROXY_SECRET), PROXY_SECRET)).toBe(true);
    expect(await verifyProxySecret(headers(), PROXY_SECRET)).toBe(false);
    expect(await verifyProxySecret(headers(""), PROXY_SECRET)).toBe(false);
    expect(await verifyProxySecret(headers(`${PROXY_SECRET}x`), PROXY_SECRET)).toBe(false);
    expect(await verifyProxySecret(headers(PROXY_SECRET), "")).toBe(false);
  });

  it("refuses direct auth requests without the secret or with a wrong one", async () => {
    const t = deployment();
    const missing = await browser(t).call("/get-session", { proxySecret: null });
    expect(missing.status).toBe(403);
    expect(await missing.json()).toMatchObject({ code: "FORBIDDEN" });

    const wrong = await browser(t).call("/get-session", { proxySecret: "wrong-secret" });
    expect(wrong.status).toBe(403);
    expect(await wrong.json()).toMatchObject({ code: "FORBIDDEN" });

    const allowed = await browser(t).call("/get-session");
    expect(allowed.status).toBe(200);
  });

  it("allows Convex's public JWKS and OIDC discovery routes without the proxy secret", async () => {
    const t = deployment();
    const jwks = await browser(t).request("/api/auth/convex/jwks", { proxySecret: null });
    expect(jwks.status).toBe(200);
    expect(await jwks.json()).toHaveProperty("keys");

    const discovery = await browser(t).request(
      "/api/auth/convex/.well-known/openid-configuration",
      { proxySecret: null },
    );
    expect(discovery.status).toBe(200);

    const postJwks = await browser(t).request("/api/auth/convex/jwks", {
      method: "POST",
      proxySecret: null,
    });
    expect(postJwks.status).toBe(403);

    for (const path of [
      "/api/auth/get-session",
      "/api/auth/convex/token",
      "/api/auth/convex/jwks/extra",
    ]) {
      const response = await browser(t).request(path, { proxySecret: null });
      expect(response.status, path).toBe(403);
    }
  });

  it("guards /api/v1/health and serves it through the proxy", async () => {
    const t = deployment();
    const direct = await browser(t).request("/api/v1/health", { proxySecret: null });
    expect(direct.status).toBe(403);

    const response = await browser(t).request("/api/v1/health");
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await response.json()).toMatchObject({
      status: "healthy",
      timestamp: expect.any(String),
    });
  });

  it("answers unmatched API paths with a JSON 404", async () => {
    const t = deployment();
    for (const [method, path] of [
      ["GET", "/api/v1/nope"],
      ["POST", "/api/v1/nope"],
      ["DELETE", "/api/auth/sign-in/magic-link"],
      ["GET", "/api"],
    ] as const) {
      const response = await browser(t).request(path, { method });
      expect(response.status, `${method} ${path}`).toBe(404);
      expect(response.headers.get("content-type")).toContain("application/json");
      expect(await response.json()).toMatchObject({ code: "NOT_FOUND" });
    }
  });
});

describe("forwarded client IP", () => {
  it("reads only the trusted header and ignores spoofable ones", () => {
    expect(
      forwardedClientIp(
        new Headers({
          [TRUSTED_CLIENT_IP_HEADER]: "203.0.113.7",
          "x-forwarded-for": "9.9.9.9",
          "cf-connecting-ip": "8.8.8.8",
        }),
      ),
    ).toBe("203.0.113.7");
    expect(forwardedClientIp(new Headers({ "x-forwarded-for": "9.9.9.9" }))).toBeNull();
    expect(forwardedClientIp(new Headers({ [TRUSTED_CLIENT_IP_HEADER]: "  " }))).toBeNull();
  });
});

import { describe, expect, it, vi } from "vitest";

import { createAuth, getSession } from "../auth";
import { ConfigError, getEnv } from "../lib/env";
import {
  APPLE_ENV,
  BETTER_AUTH_SECRET,
  browser,
  deployment,
  EMAIL_ENV,
  GITHUB_ENV,
  GOOGLE_ENV,
  network,
  PROXY_SECRET,
  setupTestDeployment,
  SITE,
  type Deployment,
} from "../../tests/helpers";

setupTestDeployment();

async function expectClosed(t: Deployment) {
  const auth = await browser(t).call("/get-session");
  expect(auth.status).toBe(503);
  expect(await auth.json()).toMatchObject({ code: "SERVER_NOT_CONFIGURED" });

  const health = await browser(t).request("/api/v1/health");
  expect(health.status).toBe(503);
  expect(await health.json()).toMatchObject({ code: "SERVER_NOT_CONFIGURED" });
}

describe("deployment variables", () => {
  it("a fresh deployment with no variables loads, then fails closed", async () => {
    vi.stubEnv("BETTER_AUTH_SECRET", "");
    await expectClosed(deployment());
    expect(network.logs.join("\n")).toContain("BETTER_AUTH_SECRET");
  });

  it("refuses a secret shorter than 32 characters without logging it", async () => {
    vi.stubEnv("BETTER_AUTH_SECRET", "too-short");
    await expectClosed(deployment());
    expect(network.logs.join("\n")).toContain("BETTER_AUTH_SECRET");
    expect(network.logs.join("\n")).not.toContain("too-short");
  });

  it("refuses a missing or short PROXY_SECRET", async () => {
    vi.stubEnv("PROXY_SECRET", "short");
    await expectClosed(deployment());
    expect(network.logs.join("\n")).toContain("PROXY_SECRET");
    expect(network.logs.join("\n")).not.toContain("short");
  });

  it("refuses an invalid BETTER_AUTH_URL", async () => {
    vi.stubEnv("BETTER_AUTH_URL", "not a url");
    await expectClosed(deployment());
    expect(network.logs.join("\n")).toContain("BETTER_AUTH_URL");
  });

  it.each([
    ["GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET"],
    ["GITHUB_CLIENT_ID", "GITHUB_CLIENT_SECRET"],
    ["APPLE_CLIENT_ID", "APPLE_CLIENT_SECRET"],
    ["RESEND_API_KEY", "AUTH_EMAIL_FROM"],
  ])("only %s set is an error naming %s", async (present, missing) => {
    vi.stubEnv(present, "only-one");
    await expectClosed(deployment());
    expect(network.logs.join("\n")).toContain(missing);
    expect(network.logs.join("\n")).not.toContain("only-one");
  });

  it("getSession fails closed when the deployment variables are invalid", async () => {
    vi.stubEnv("BETTER_AUTH_SECRET", "");
    const t = deployment();
    await expect(t.run((ctx) => getSession(ctx, new Headers()))).rejects.toThrow(ConfigError);
  });

  it("reads and normalizes the explicit values", () => {
    vi.stubEnv("BETTER_AUTH_URL", `${SITE}/`);
    vi.stubEnv("CORS_ORIGIN", "https://one.example, https://two.example");
    for (const [name, value] of Object.entries({
      ...GOOGLE_ENV,
      ...GITHUB_ENV,
      ...APPLE_ENV,
      ...EMAIL_ENV,
    })) {
      vi.stubEnv(name, value);
    }
    expect(getEnv()).toEqual({
      authSecret: BETTER_AUTH_SECRET,
      betterAuthUrl: SITE,
      proxySecret: PROXY_SECRET,
      corsOrigins: ["https://one.example", "https://two.example"],
      google: { clientId: "google-id", clientSecret: "google-secret" },
      github: { clientId: "github-id", clientSecret: "github-secret" },
      apple: {
        clientId: "apple-id",
        clientSecret: "apple-secret",
        appBundleIdentifier: "app.yui.desktop",
      },
      email: { apiKey: "re_test_key", from: "Yui <no-reply@example.test>" },
    });
  });

  it("defaults providers off and reports ConfigError without values", () => {
    expect(getEnv()).toMatchObject({
      betterAuthUrl: SITE,
      corsOrigins: [],
      google: null,
      github: null,
      apple: null,
      email: null,
    });
    vi.stubEnv("BETTER_AUTH_SECRET", "short");
    expect(() => getEnv()).toThrow(ConfigError);
    try {
      getEnv();
    } catch (err) {
      expect((err as Error).message).not.toContain("short");
    }
  });
});

describe("Better Auth options", () => {
  setupTestDeployment({
    ...GOOGLE_ENV,
    ...GITHUB_ENV,
    ...APPLE_ENV,
    CORS_ORIGIN: "https://preview.askyui.app",
  });

  it("uses the fixed baseURL, encrypted tokens, secure cookies and trusted origins", async () => {
    const t = deployment();
    const options = await t.run(async (ctx) => {
      const auth = createAuth(ctx);
      const context = await auth.$context;
      return {
        baseURL: auth.options.baseURL,
        account: auth.options.account,
        advanced: auth.options.advanced,
        trustedOrigins: context.trustedOrigins,
        pluginIds: (auth.options.plugins ?? []).map((plugin) => plugin.id),
        socialProviders: Object.keys(auth.options.socialProviders ?? {}).sort(),
      };
    });

    expect(options.baseURL).toBe(SITE);
    expect(options.account).toMatchObject({ encryptOAuthTokens: true });
    expect(options.advanced?.defaultCookieAttributes).toMatchObject({
      sameSite: "none",
      secure: true,
      httpOnly: true,
    });
    expect(options.trustedOrigins).toEqual(
      expect.arrayContaining([
        SITE,
        "https://preview.askyui.app",
        "https://appleid.apple.com",
        "yui:/",
      ]),
    );
    expect(options.pluginIds).toEqual(expect.arrayContaining(["bearer", "electron", "magic-link"]));
    expect(options.pluginIds).not.toContain("custom-session");
    expect(options.socialProviders).toEqual(["apple", "github", "google"]);
  });

  it("does not trust Apple's origin when Apple sign-in is off", async () => {
    vi.stubEnv("APPLE_CLIENT_ID", "");
    vi.stubEnv("APPLE_CLIENT_SECRET", "");
    const t = deployment();
    const trustedOrigins = await t.run(async (ctx) => {
      const context = await createAuth(ctx).$context;
      return context.trustedOrigins;
    });
    expect(trustedOrigins).not.toContain("https://appleid.apple.com");
  });
});

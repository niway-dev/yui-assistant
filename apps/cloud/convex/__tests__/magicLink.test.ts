import { describe, expect, it } from "vitest";

import {
  isLocalAuthUrl,
  missingEmailProviderMagicLinkSender,
  selectMagicLinkSender,
  type SendMagicLink,
} from "../lib/magicLink";
import {
  browser,
  deployment,
  EMAIL_ENV,
  network,
  requestMagicLink,
  setupTestDeployment,
  SITE,
} from "../../tests/helpers";

describe("magic-link sender selection", () => {
  it("treats local hosts as local and everything else as deployed", () => {
    expect(isLocalAuthUrl(undefined)).toBe(true);
    expect(isLocalAuthUrl("http://localhost:5173")).toBe(true);
    expect(isLocalAuthUrl("http://127.0.0.1:3210")).toBe(true);
    expect(isLocalAuthUrl("http://[::1]:3210")).toBe(true);
    expect(isLocalAuthUrl(SITE)).toBe(false);
    expect(isLocalAuthUrl("not a url")).toBe(false);
  });

  it("uses a configured email sender first", async () => {
    const sent: unknown[] = [];
    const emailSender: SendMagicLink = async (message) => {
      sent.push(message);
    };
    const sender = selectMagicLinkSender({ emailSender, authUrl: SITE });
    expect(sender).toBe(emailSender);
    await sender({ email: "ada@example.com", url: "https://askyui.app/magic" });
    expect(sent).toEqual([{ email: "ada@example.com", url: "https://askyui.app/magic" }]);
  });

  it("logs the link only on a local host, never on a deployed host", async () => {
    const logs: string[] = [];
    const originalInfo = console.info;
    console.info = (...args: unknown[]) => {
      logs.push(args.map(String).join(" "));
    };
    try {
      const link = "https://askyui.app/api/auth/magic-link/verify?token=secret-token";
      await selectMagicLinkSender({ emailSender: undefined, authUrl: "http://localhost:5173" })({
        email: "ada@example.com",
        url: link,
      });
      expect(logs.join("\n")).toContain(link);

      logs.length = 0;
      const deployed = selectMagicLinkSender({ emailSender: undefined, authUrl: SITE });
      expect(deployed).toBe(missingEmailProviderMagicLinkSender);
      await expect(deployed({ email: "ada@example.com", url: link })).rejects.toThrow(
        /was not logged/,
      );
      expect(logs.join("\n")).not.toContain("secret-token");
      expect(logs.join("\n")).not.toContain("magic-link/verify");
    } finally {
      console.info = originalInfo;
    }
  });
});

describe("magic link delivery", () => {
  setupTestDeployment(EMAIL_ENV);

  it("emails a link on the fixed BETTER_AUTH_URL, ignoring forwarded host headers", async () => {
    const t = deployment();
    const { url } = await requestMagicLink(t, "ada@example.com", {
      headers: { host: "evil.example", "x-forwarded-host": "evil.example" },
    });

    const parsed = new URL(url);
    expect(parsed.origin).toBe(SITE);
    expect(parsed.pathname).toBe("/api/auth/magic-link/verify");
    expect(parsed.searchParams.get("token")).toBeTruthy();
    expect(network.emails).toHaveLength(1);
    expect(network.emails[0]?.to).toBe("ada@example.com");
    expect(network.emails[0]?.subject.toLowerCase()).toContain("sign in");
  });

  it("signs in with the link and sets SameSite=None; Secure; HttpOnly cookies", async () => {
    const t = deployment();
    const { url } = await requestMagicLink(t, "ada@example.com");
    const parsed = new URL(url);
    const client = browser(t);
    const response = await client.request(`${parsed.pathname}${parsed.search}`, {
      origin: null,
    });
    expect(response.status).toBe(302);
    const setCookie = response.headers.getSetCookie().join("\n");
    expect(setCookie).toMatch(/HttpOnly/i);
    expect(setCookie).toMatch(/SameSite=None/i);
    expect(setCookie).toMatch(/Secure/i);

    const session = await client.call("/get-session");
    expect(((await session.json()) as { user: { email: string } } | null)?.user.email).toBe(
      "ada@example.com",
    );
  });
});

describe("magic link without an email provider on a deployed host", () => {
  setupTestDeployment();

  it("fails closed and never logs the sign-in link", async () => {
    const t = deployment();
    const response = await browser(t).call("/sign-in/magic-link", {
      body: { email: "ada@example.com", callbackURL: "/dashboard" },
    });
    expect(response.status).toBeGreaterThanOrEqual(400);
    expect(response.status).not.toBe(200);

    const body = await response.text();
    const logs = network.logs.join("\n");
    for (const text of [body, logs]) {
      expect(text).not.toContain("magic-link/verify");
      expect(text).not.toContain("token=");
    }
    expect(logs).toContain("RESEND_API_KEY");
    expect(network.emails).toHaveLength(0);
  });
});

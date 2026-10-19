import { createHash, randomBytes } from "node:crypto";
import { betterAuth } from "better-auth";
import { memoryAdapter } from "better-auth/adapters/memory";
import { magicLink } from "better-auth/plugins";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  AUTH_ERROR_URL,
  DESKTOP_CALLBACK_URL,
  DESKTOP_CLIENT_ID,
  DESKTOP_CODE_EXPIRES_IN_SECONDS,
  DESKTOP_SCHEME,
  DESKTOP_TRUSTED_ORIGIN,
  desktopSignInOptions,
} from "./desktop-auth";

/**
 * The whole desktop sign-in exchange, in process: the real `betterAuth()` with the real
 * `desktopSignInOptions()` (electron plugin, bearer, trusted origin, error URL) over Better Auth's
 * in-memory adapter, so no database or network is involved. Requests go through `auth.handler`,
 * the same entry the Worker uses.
 *
 * Not covered: Google/Apple (no OAuth round trip here, only the callback's error redirect), the
 * Drizzle adapter and the real `verification` table, the web proxy/Service Binding, the Secure /
 * SameSite=None cookie attributes production sets (this instance uses the defaults on http), and
 * the Electron main process (`authenticate`, `handleDeepLink`, Keychain).
 */

const WEB = "http://localhost:3001";
const DESKTOP_ORIGIN = DESKTOP_TRUSTED_ORIGIN;

type Db = Record<string, Record<string, unknown>[]>;

function makeAuth(trustedOrigins: string[] = desktopSignInOptions().trustedOrigins) {
  const db: Db = { user: [], session: [], account: [], verification: [] };
  const sentLinks: { email: string; url: string }[] = [];
  const desktop = desktopSignInOptions();
  const auth = betterAuth({
    appName: "Yui test",
    baseURL: WEB,
    secret: "test-secret-test-secret-test-secret-123",
    database: memoryAdapter(db),
    emailAndPassword: { enabled: false },
    // Better Auth skips origin checks under NODE_ENV=test; turn them on so trust is really tested.
    advanced: { disableOriginCheck: false, disableCSRFCheck: false },
    socialProviders: { google: { clientId: "id", clientSecret: "secret" } },
    trustedOrigins: [WEB, ...trustedOrigins],
    onAPIError: desktop.onAPIError,
    plugins: [
      ...desktop.plugins,
      magicLink({
        sendMagicLink: async ({ email, url }) => {
          sentLinks.push({ email, url });
        },
      }),
    ],
  });
  return { auth, db, sentLinks };
}

/** What the desktop main process generates before opening the browser (RFC 7636, S256). */
function pkce() {
  const verifier = randomBytes(32).toString("base64url");
  return {
    verifier,
    challenge: createHash("sha256").update(verifier).digest("base64url"),
    state: randomBytes(12).toString("hex"),
  };
}

class Browser {
  private jar = new Map<string, string>();
  constructor(private readonly auth: ReturnType<typeof makeAuth>["auth"]) {}

  cookie(name: string): string | undefined {
    return this.jar.get(name);
  }

  header(): string {
    return [...this.jar].map(([k, v]) => `${k}=${v}`).join("; ");
  }

  async fetch(
    path: string,
    init: Omit<RequestInit, "headers"> & { origin?: string; headers?: Record<string, string> } = {},
  ): Promise<Response> {
    const headers = new Headers(init.headers);
    if (this.jar.size > 0) headers.set("cookie", this.header());
    headers.set("origin", init.origin ?? WEB);
    if (init.body && !headers.has("content-type")) headers.set("content-type", "application/json");
    const res = await this.auth.handler(
      new Request(`${WEB}/api/auth${path}`, { ...init, headers, redirect: "manual" }),
    );
    for (const line of res.headers.getSetCookie()) {
      const [pair = "", ...attrs] = line.split(";");
      const eq = pair.indexOf("=");
      const name = pair.slice(0, eq);
      const value = pair.slice(eq + 1);
      const expired = attrs.some((a) => /^\s*max-age=0\s*$/i.test(a)) || value === "";
      if (expired) this.jar.delete(name);
      else this.jar.set(name, value);
    }
    return res;
  }
}

function query(p: ReturnType<typeof pkce>, clientId = DESKTOP_CLIENT_ID): string {
  return new URLSearchParams({
    client_id: clientId,
    state: p.state,
    code_challenge: p.challenge,
  }).toString();
}

/** What `@better-auth/electron`'s own `authenticate()` does with the `#token=` value. */
function decodeRedirectToken(token: string): { identifier: string; state: string } | null {
  try {
    const json = Buffer.from(decodeURIComponent(token), "base64url").toString("utf8");
    const parsed = JSON.parse(json) as { identifier?: unknown; state?: unknown };
    return typeof parsed.identifier === "string" && typeof parsed.state === "string"
      ? { identifier: parsed.identifier, state: parsed.state }
      : null;
  } catch {
    return null;
  }
}

async function exchange(
  auth: ReturnType<typeof makeAuth>["auth"],
  body: { token: string; state: string; code_verifier: string },
  origin: string = DESKTOP_ORIGIN,
): Promise<Response> {
  // The desktop sends no cookies on this call and an `Origin` of `yui:/`, like the electron client.
  return auth.handler(
    new Request(`${WEB}/api/auth/electron/token`, {
      method: "POST",
      headers: { "content-type": "application/json", origin },
      body: JSON.stringify(body),
    }),
  );
}

/**
 * Signs a browser in by magic link with the desktop query on the request that asks for the link
 * (the way the /auth/desktop page does it), then opens the emailed link in the same browser.
 */
async function signInWithMagicLink(
  ctx: ReturnType<typeof makeAuth>,
  browser: Browser,
  p: ReturnType<typeof pkce>,
  email = "ana@example.com",
) {
  const callbackURL = `/auth/desktop?${query(p)}`;
  const asked = await browser.fetch(`/sign-in/magic-link?${query(p)}`, {
    method: "POST",
    body: JSON.stringify({ email, callbackURL }),
  });
  expect(asked.status).toBe(200);
  const link = ctx.sentLinks.at(-1)!.url;
  const verified = await browser.fetch(link.slice(link.indexOf("/magic-link/verify")), {});
  return { verified, callbackURL };
}

let ctx: ReturnType<typeof makeAuth>;
beforeEach(() => {
  ctx = makeAuth();
});
afterEach(() => {
  vi.useRealTimers();
});

describe("desktop sign-in constants", () => {
  it("pins the values the desktop app keeps a copy of", () => {
    expect(DESKTOP_CLIENT_ID).toBe("yui-desktop");
    expect(DESKTOP_SCHEME).toBe("yui");
    expect(DESKTOP_CALLBACK_URL).toBe("yui://auth/callback");
    expect(DESKTOP_TRUSTED_ORIGIN).toBe("yui:/");
    expect(DESKTOP_CODE_EXPIRES_IN_SECONDS).toBe(300);
    expect(AUTH_ERROR_URL).toBe("/login");
  });

  it("trusts the bare scheme origin the electron client sends", async () => {
    expect((await ctx.auth.$context).trustedOrigins).toContain("yui:/");
  });
});

describe("authorization code and PKCE exchange", () => {
  it("turns a magic-link sign-in into a code, then a NEW session for the desktop", async () => {
    const browser = new Browser(ctx.auth);
    const p = pkce();
    const { verified } = await signInWithMagicLink(ctx, browser, p);
    expect(verified.status).toBe(302);

    // The page reads this cookie; it is the value that goes in `yui://auth/callback#token=`.
    const redirectToken = browser.cookie("better-auth.yui-desktop");
    expect(redirectToken).toBeTruthy();
    const decoded = decodeRedirectToken(redirectToken!);
    expect(decoded).toEqual({
      identifier: expect.stringMatching(/^[A-Za-z0-9]{32}$/),
      state: p.state,
    });

    const res = await exchange(ctx.auth, {
      token: decoded!.identifier,
      state: p.state,
      code_verifier: p.verifier,
    });
    expect(res.status).toBe(200);
    const { token, user } = (await res.json()) as { token: string; user: { email: string } };
    expect(user.email).toBe("ana@example.com");

    // A different session from the browser's, both alive.
    const sessions = ctx.db.session!;
    expect(sessions).toHaveLength(2);
    const browserToken = sessions.find((s) => s.token !== token)!.token;
    expect(token).not.toBe(browserToken);
    expect(sessions.find((s) => s.token === token)?.userId).toBe(sessions[0]!.userId);
  });

  it("shows the app the full redirect token, not the bare 32-character code", async () => {
    // The docs describe a 32-character code for manual `authenticate({ token })`, but the 1.7.11
    // client decodes `base64url(JSON{identifier,state})` first. Only the cookie value survives that.
    const browser = new Browser(ctx.auth);
    const p = pkce();
    await signInWithMagicLink(ctx, browser, p);
    const redirectToken = browser.cookie("better-auth.yui-desktop")!;
    const decoded = decodeRedirectToken(redirectToken)!;
    expect(decodeRedirectToken(redirectToken)).not.toBeNull();
    expect(decodeRedirectToken(decoded.identifier)).toBeNull();
  });

  it("lets an already signed-in browser transfer itself, and returns the same two values", async () => {
    const browser = new Browser(ctx.auth);
    // Signed in WITHOUT the desktop query: no code yet.
    const plain = pkce();
    await browser.fetch("/sign-in/magic-link", {
      method: "POST",
      body: JSON.stringify({ email: "ana@example.com", callbackURL: "/dashboard" }),
    });
    const link = ctx.sentLinks.at(-1)!.url;
    await browser.fetch(link.slice(link.indexOf("/magic-link/verify")));
    expect(browser.cookie("better-auth.yui-desktop")).toBeUndefined();

    const res = await browser.fetch(`/electron/transfer-user?${query(plain)}`, {
      method: "POST",
      body: JSON.stringify({}),
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { electron_authorization_code: string; redirect: boolean };
    expect(body.redirect).toBe(false);
    const decoded = decodeRedirectToken(browser.cookie("better-auth.yui-desktop")!);
    expect(decoded).toEqual({ identifier: body.electron_authorization_code, state: plain.state });

    const ex = await exchange(ctx.auth, {
      token: body.electron_authorization_code,
      state: plain.state,
      code_verifier: plain.verifier,
    });
    expect(ex.status).toBe(200);
  });

  it("accepts a code only once", async () => {
    const browser = new Browser(ctx.auth);
    const p = pkce();
    await signInWithMagicLink(ctx, browser, p);
    const { identifier } = decodeRedirectToken(browser.cookie("better-auth.yui-desktop")!)!;
    const body = { token: identifier, state: p.state, code_verifier: p.verifier };
    expect((await exchange(ctx.auth, body)).status).toBe(200);
    expect((await exchange(ctx.auth, body)).status).toBe(404);
  });

  it("stores the code for 300 seconds and rejects it after that", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-10-19T12:00:00Z"));
    const browser = new Browser(ctx.auth);
    const p = pkce();
    await signInWithMagicLink(ctx, browser, p);
    const { identifier } = decodeRedirectToken(browser.cookie("better-auth.yui-desktop")!)!;

    const row = ctx.db.verification!.find((v) => v.identifier === `electron:${identifier}`)!;
    expect((row.expiresAt as Date).getTime() - Date.now()).toBe(300_000);

    vi.setSystemTime(new Date("2026-10-19T12:05:01Z"));
    const res = await exchange(ctx.auth, {
      token: identifier,
      state: p.state,
      code_verifier: p.verifier,
    });
    expect(res.status).toBe(404);
  });

  it("still accepts the code just inside the 300 seconds", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-10-19T12:00:00Z"));
    const browser = new Browser(ctx.auth);
    const p = pkce();
    await signInWithMagicLink(ctx, browser, p);
    const { identifier } = decodeRedirectToken(browser.cookie("better-auth.yui-desktop")!)!;
    vi.setSystemTime(new Date("2026-10-19T12:04:50Z"));
    const res = await exchange(ctx.auth, {
      token: identifier,
      state: p.state,
      code_verifier: p.verifier,
    });
    expect(res.status).toBe(200);
  });

  it("rejects a wrong verifier, and the failed try burns the code", async () => {
    const browser = new Browser(ctx.auth);
    const p = pkce();
    await signInWithMagicLink(ctx, browser, p);
    const { identifier } = decodeRedirectToken(browser.cookie("better-auth.yui-desktop")!)!;

    const wrong = await exchange(ctx.auth, {
      token: identifier,
      state: p.state,
      code_verifier: randomBytes(32).toString("base64url"),
    });
    expect(wrong.status).toBe(400);
    expect(((await wrong.json()) as { code: string }).code).toBe("INVALID_CODE_VERIFIER");

    const retry = await exchange(ctx.auth, {
      token: identifier,
      state: p.state,
      code_verifier: p.verifier,
    });
    expect(retry.status).toBe(404);
  });

  it("uses S256: the challenge itself is not accepted as a verifier", async () => {
    const browser = new Browser(ctx.auth);
    const p = pkce();
    await signInWithMagicLink(ctx, browser, p);
    const { identifier } = decodeRedirectToken(browser.cookie("better-auth.yui-desktop")!)!;
    const res = await exchange(ctx.auth, {
      token: identifier,
      state: p.state,
      code_verifier: p.challenge,
    });
    expect(res.status).toBe(400);
  });

  it("rejects a wrong state", async () => {
    const browser = new Browser(ctx.auth);
    const p = pkce();
    await signInWithMagicLink(ctx, browser, p);
    const { identifier } = decodeRedirectToken(browser.cookie("better-auth.yui-desktop")!)!;
    const res = await exchange(ctx.auth, {
      token: identifier,
      state: "another-state",
      code_verifier: p.verifier,
    });
    expect(res.status).toBe(400);
    expect(((await res.json()) as { code: string }).code).toBe("STATE_MISMATCH");
  });

  it("issues no code for a wrong client id", async () => {
    const browser = new Browser(ctx.auth);
    const p = pkce();
    const asked = await browser.fetch(`/sign-in/magic-link?${query(p, "not-yui")}`, {
      method: "POST",
      body: JSON.stringify({ email: "ana@example.com", callbackURL: "/dashboard" }),
    });
    expect(asked.status).toBe(200);
    const link = ctx.sentLinks.at(-1)!.url;
    await browser.fetch(link.slice(link.indexOf("/magic-link/verify")));
    expect(browser.cookie("better-auth.yui-desktop")).toBeUndefined();
    expect(
      ctx.db.verification!.filter((v) => String(v.identifier).startsWith("electron:")),
    ).toEqual([]);

    const transfer = await browser.fetch(`/electron/transfer-user?${query(p, "not-yui")}`, {
      method: "POST",
      body: JSON.stringify({}),
    });
    expect(transfer.status).toBe(400);
    expect(((await transfer.json()) as { code: string }).code).toBe("INVALID_CLIENT_ID");
  });

  it("rejects a code that was never issued", async () => {
    const p = pkce();
    const res = await exchange(ctx.auth, {
      token: "A".repeat(32),
      state: p.state,
      code_verifier: p.verifier,
    });
    expect(res.status).toBe(404);
  });
});

describe("origin trust", () => {
  /** A signed-in browser asking the server to hand its session to the app, from `origin`. */
  async function transferFrom(c: ReturnType<typeof makeAuth>, origin: string) {
    const browser = new Browser(c.auth);
    const p = pkce();
    await signInWithMagicLink(c, browser, p);
    return browser.fetch(`/electron/transfer-user?${query(p)}`, {
      method: "POST",
      origin,
      body: JSON.stringify({}),
    });
  }

  it("accepts the bare scheme origin the electron client sends", async () => {
    expect((await transferFrom(ctx, DESKTOP_ORIGIN)).status).toBe(200);
  });

  it.each([
    ["an unknown scheme origin", "evil:/"],
    ["an unknown web origin", "https://evil.example"],
    ["a web origin that merely contains the scheme", "https://yui.evil.example"],
    ["a scheme that only starts with ours", "yuix:/"],
    ["a scheme that only starts with ours, with a host", "yui-evil://app"],
  ])("refuses a cookie-carrying request from %s", async (_name, origin) => {
    expect((await transferFrom(ctx, origin)).status).toBe(403);
  });

  it.each([
    ["a look-alike host under the scheme", "yui://app.evil.example"],
    ["another host under the scheme", "yui://other"],
    ["the scheme with a host", "yui://app"],
  ])("trusts %s too: a bare `yui:/` pattern trusts the whole scheme", async (_name, origin) => {
    // Pinned on purpose. Better Auth 1.7.11 matches a pattern WITHOUT an authority on the scheme
    // alone, so no host under `yui://` can be told apart from `yui:/`. The auth playbook expects
    // these to be refused; they are not, and cannot be while `yui:/` is trusted. It does not widen
    // the attack surface: a web page cannot send an `Origin` with this scheme, and a local process
    // can already send `yui:/`. If an upgrade starts refusing these, this test names the change.
    expect((await transferFrom(ctx, origin)).status).toBe(200);
  });

  it("is not enough to trust a host-bearing pattern: Better Auth 1.7 matches the host exactly", async () => {
    // The mistake the playbook warns about: `yui://app` looks right and never matches `yui:/`.
    const hostOnly = makeAuth(["yui://app"]);
    expect((await transferFrom(hostOnly, DESKTOP_ORIGIN)).status).toBe(403);
  });
});

describe("the desktop's session token", () => {
  /**
   * The exchange answers with the raw session token in the body and the SIGNED one in the
   * `set-auth-token` header. The desktop stores and sends the signed one.
   */
  async function desktopSession() {
    const browser = new Browser(ctx.auth);
    const p = pkce();
    await signInWithMagicLink(ctx, browser, p);
    const { identifier } = decodeRedirectToken(browser.cookie("better-auth.yui-desktop")!)!;
    const res = await exchange(ctx.auth, {
      token: identifier,
      state: p.state,
      code_verifier: p.verifier,
    });
    const { token: unsigned } = (await res.json()) as { token: string };
    const signed = res.headers.get("set-auth-token")!;
    return { browser, signed, unsigned };
  }

  function getSession(token: string) {
    return ctx.auth.handler(
      new Request(`${WEB}/api/auth/get-session`, {
        headers: { authorization: `Bearer ${token}`, origin: DESKTOP_ORIGIN },
      }),
    );
  }

  it("returns a signed token in set-auth-token, different from the stored session token", async () => {
    const { signed, unsigned } = await desktopSession();
    expect(signed).toBeTruthy();
    expect(signed).not.toBe(unsigned);
    expect(decodeURIComponent(signed).startsWith(`${unsigned}.`)).toBe(true);
  });

  it("authenticates /api/auth/get-session and auth.api.getSession as a signed Bearer token", async () => {
    const { signed, unsigned } = await desktopSession();
    const viaHttp = await getSession(signed);
    expect(((await viaHttp.json()) as { user: { email: string } }).user.email).toBe(
      "ana@example.com",
    );

    // This is what apps/server-hono's session middleware calls for /api/v1/*.
    const viaApi = await ctx.auth.api.getSession({
      headers: new Headers({ authorization: `Bearer ${signed}` }),
    });
    expect(viaApi?.user.email).toBe("ana@example.com");
    expect(viaApi?.session.token).toBe(unsigned);
  });

  it("refuses the unsigned session token", async () => {
    const { unsigned } = await desktopSession();
    expect(await (await getSession(unsigned)).json()).toBeNull();
    expect(
      await ctx.auth.api.getSession({
        headers: new Headers({ authorization: `Bearer ${unsigned}` }),
      }),
    ).toBeNull();
  });

  it("refuses a signed token whose signature was altered", async () => {
    const { signed } = await desktopSession();
    const forged = `${signed.slice(0, -4)}AAAA`;
    expect(await (await getSession(forged)).json()).toBeNull();
  });

  it("is not a session at all without the header", async () => {
    await desktopSession();
    const res = await ctx.auth.api.getSession({ headers: new Headers() });
    expect(res).toBeNull();
  });

  it("signing out with the Bearer token alone (no cookie, no Origin) ends only the desktop session", async () => {
    const { browser, signed } = await desktopSession();
    const out = await ctx.auth.handler(
      new Request(`${WEB}/api/auth/sign-out`, {
        method: "POST",
        headers: { authorization: `Bearer ${signed}`, "content-type": "application/json" },
        body: "{}",
      }),
    );
    expect(out.status).toBe(200);
    expect(
      await ctx.auth.api.getSession({
        headers: new Headers({ authorization: `Bearer ${signed}` }),
      }),
    ).toBeNull();
    const still = await browser.fetch("/get-session");
    expect(((await still.json()) as { user: { email: string } } | null)?.user.email).toBe(
      "ana@example.com",
    );
  });
});

describe("OAuth state errors", () => {
  it("send the browser to /login instead of Better Auth's error page", async () => {
    const browser = new Browser(ctx.auth);
    const res = await browser.fetch("/callback/google?code=abc&state=not-a-real-state");
    expect(res.status).toBe(302);
    const location = res.headers.get("location")!;
    expect(location.startsWith("/login?error=")).toBe(true);
    expect(location).not.toContain("/api/auth/error");
  });
});

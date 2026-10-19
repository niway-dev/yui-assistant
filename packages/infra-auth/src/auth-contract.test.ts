/**
 * Contract test: the Better Auth behaviour Yui's web app and server depend on.
 *
 * It builds a real `betterAuth(...)` in process from this package's config (`baseConfig`, the
 * magic-link and custom-session plugins, `buildSocialProviders`), swaps only the database for
 * Better Auth's in-memory adapter, and drives it through `auth.handler(new Request(...))`. No
 * database, no network, no provider is contacted.
 *
 * `buildAuth` mirrors `apps/server-hono/src/lib/auth.ts`; keep the two in step. When this file
 * fails after a Better Auth bump, the bump changed something a user or client can observe.
 */
import { betterAuth } from "better-auth";
import { memoryAdapter } from "better-auth/adapters/memory";
import { getAuthTables } from "better-auth/db";
import { customSession, magicLink } from "better-auth/plugins";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  APPLE_ID_ORIGIN,
  buildSocialProviders,
  type SocialProviderEnv,
} from "./config/social-providers";
import { authSchema, baseConfig, SESSION_EXPIRES_IN_SECONDS } from "./config/base-config";
import { getCustomSession } from "./config/functions";
import { MAGIC_LINK_EXPIRES_IN_SECONDS, type MagicLinkMessage } from "./config/magic-link";

// `baseConfig` builds the Neon client at import time, and `neon()` refuses an empty connection
// string. It is replaced by the memory adapter below, so this address is never contacted.
vi.hoisted(() => {
  process.env.DATABASE_URL ??= "postgresql://contract:test@127.0.0.1:1/never-contacted";
});

const BASE_URL = "http://localhost:3000";
/** The web app's origin (`CORS_ORIGIN` on the server). */
const WEB_ORIGIN = "http://localhost:3001";
const CALLBACK_URL = `${WEB_ORIGIN}/dashboard`;
const ERROR_CALLBACK_URL = `${WEB_ORIGIN}/login`;

const OAUTH_ENV: SocialProviderEnv = {
  GOOGLE_CLIENT_ID: "google-client-id",
  GOOGLE_CLIENT_SECRET: "google-client-secret",
  APPLE_CLIENT_ID: "com.example.yui.web",
  APPLE_CLIENT_SECRET: "apple-client-secret",
};

/** `scrypt("correct horse battery", salt, 64)` in the `salt:hash` format `baseConfig` stores. */
const STORED_PASSWORD_HASH =
  "0f1e2d3c4b5a69788796a5b4c3d2e1f0:ce103aaeceadf4a03088f0d058daf024f6fe5ae508952e38233342e61e86f6e876783356e4b2133e0d5dfc9a7435a5f9edf3c4cdcdb1f4b4b0203980ff31444f";

type MemoryDb = Record<"user" | "session" | "account" | "verification", Record<string, unknown>[]>;

function buildAuth(options: { social?: SocialProviderEnv; emailPassword?: boolean } = {}) {
  const db: MemoryDb = { user: [], session: [], account: [], verification: [] };
  const sent: MagicLinkMessage[] = [];
  const socialProviders = buildSocialProviders(options.social ?? {});
  const auth = betterAuth({
    ...baseConfig,
    database: memoryAdapter(db),
    baseURL: BASE_URL,
    secret: "contract-test-secret-at-least-32-characters-long",
    // The refusals below are expected; keep their error logs out of the test output.
    logger: { disabled: true },
    emailAndPassword: { ...baseConfig.emailAndPassword, enabled: options.emailPassword ?? false },
    // Better Auth skips its origin check when it detects a test runner (`isTest()`). Production
    // runs with the check on, so turn it back on to test what users get.
    advanced: { ...baseConfig.advanced, disableOriginCheck: false },
    socialProviders,
    trustedOrigins: [WEB_ORIGIN, ...(socialProviders.apple ? [APPLE_ID_ORIGIN] : [])],
    plugins: [
      ...(baseConfig.plugins ?? []),
      magicLink({
        expiresIn: MAGIC_LINK_EXPIRES_IN_SECONDS,
        sendMagicLink: async ({ email, url }) => {
          sent.push({ email, url });
        },
      }),
      customSession(getCustomSession, baseConfig),
    ],
  });
  return { auth, db, sent };
}

type Auth = ReturnType<typeof buildAuth>["auth"];

function post(auth: Auth, path: string, body: unknown, headers: Record<string, string> = {}) {
  return auth.handler(
    new Request(`${BASE_URL}/api/auth${path}`, {
      method: "POST",
      headers: { "content-type": "application/json", ...headers },
      body: JSON.stringify(body),
    }),
  );
}

function get(auth: Auth, url: string, headers: Record<string, string> = {}) {
  return auth.handler(new Request(url, { headers }));
}

/** `name=value` pairs from every Set-Cookie header, ready for a `cookie` request header. */
function cookieHeader(res: Response): string {
  return applySetCookies("", res);
}

/** What a browser would send after `res`: `cookies` updated by its Set-Cookie headers. */
function applySetCookies(cookies: string, res: Response): string {
  const jar = new Map(
    cookies
      .split("; ")
      .filter(Boolean)
      .map((pair) => [pair.slice(0, pair.indexOf("=")), pair] as const),
  );
  for (const header of res.headers.getSetCookie()) {
    const pair = header.split(";")[0] ?? "";
    const name = pair.slice(0, pair.indexOf("="));
    if (/;\s*Max-Age=0/i.test(header) || pair.endsWith("=")) jar.delete(name);
    else jar.set(name, pair);
  }
  return [...jar.values()].join("; ");
}

function sessionCookie(res: Response): string | undefined {
  return res.headers.getSetCookie().find((c) => c.startsWith("better-auth.session_token="));
}

async function signInWithMagicLink(auth: Auth, sent: MagicLinkMessage[], email: string) {
  const sendRes = await post(auth, "/sign-in/magic-link", {
    email,
    callbackURL: CALLBACK_URL,
    errorCallbackURL: ERROR_CALLBACK_URL,
  });
  expect(sendRes.status).toBe(200);
  const link = sent.at(-1);
  if (!link) throw new Error("no magic link was sent");
  const verifyRes = await get(auth, link.url);
  return { sendRes, link, verifyRes };
}

describe("Better Auth contract", () => {
  describe("database schema", () => {
    it("maps every model and field Better Auth writes to a column in the Drizzle tables", () => {
      const expected = getAuthTables({
        ...baseConfig,
        plugins: [
          magicLink({ sendMagicLink: async () => {} }),
          customSession(getCustomSession, baseConfig),
        ],
      });
      const tables = authSchema as unknown as Record<string, Record<string, unknown>>;

      expect(Object.keys(expected).sort()).toEqual(Object.keys(tables).sort());
      for (const [model, { fields }] of Object.entries(expected)) {
        const table = tables[model];
        for (const [field, attribute] of Object.entries(fields)) {
          const column = attribute.fieldName ?? field;
          expect(table?.[column], `${model}.${column}`).toBeDefined();
        }
      }
    });
  });

  describe("magic link", () => {
    beforeEach(() => {
      vi.useFakeTimers({ toFake: ["Date"] });
      vi.setSystemTime(new Date("2026-10-19T12:00:00Z"));
    });
    afterEach(() => {
      vi.useRealTimers();
    });

    it("sends one link to the address, pointing at the verify endpoint", async () => {
      const { auth, sent } = buildAuth();
      const { sendRes, link } = await signInWithMagicLink(auth, sent, "ana@example.com");

      expect(await sendRes.json()).toEqual({ status: true });
      expect(sent).toHaveLength(1);
      expect(link.email).toBe("ana@example.com");
      const url = new URL(link.url);
      expect(url.origin + url.pathname).toBe(`${BASE_URL}/api/auth/magic-link/verify`);
      expect(url.searchParams.get("token")).toBeTruthy();
      expect(url.searchParams.get("callbackURL")).toBe(CALLBACK_URL);
    });

    it("stores the token for 15 minutes", async () => {
      const { auth, db, sent } = buildAuth();
      await post(auth, "/sign-in/magic-link", { email: "ana@example.com" });

      expect(sent).toHaveLength(1);
      expect(db.verification).toHaveLength(1);
      const expiresAt = new Date(db.verification[0]?.expiresAt as Date).getTime();
      expect(expiresAt - Date.now()).toBe(MAGIC_LINK_EXPIRES_IN_SECONDS * 1000);
    });

    it("signs a new address up on first use and lands on the callback with a session", async () => {
      const { auth, db, sent } = buildAuth();
      const { verifyRes } = await signInWithMagicLink(auth, sent, "ana@example.com");

      expect(verifyRes.status).toBe(302);
      expect(verifyRes.headers.get("location")).toBe(CALLBACK_URL);
      expect(sessionCookie(verifyRes)).toBeDefined();
      expect(db.user).toHaveLength(1);
      expect(db.user[0]).toMatchObject({ email: "ana@example.com", emailVerified: true });
    });

    it("signs an existing user in without creating a second user", async () => {
      const { auth, db, sent } = buildAuth();
      await signInWithMagicLink(auth, sent, "ana@example.com");
      const { verifyRes } = await signInWithMagicLink(auth, sent, "ana@example.com");

      expect(verifyRes.status).toBe(302);
      expect(sessionCookie(verifyRes)).toBeDefined();
      expect(db.user).toHaveLength(1);
      expect(db.session).toHaveLength(2);
    });

    it("refuses a link used twice with INVALID_TOKEN on the error callback", async () => {
      const { auth, sent } = buildAuth();
      const { link } = await signInWithMagicLink(auth, sent, "ana@example.com");
      const again = await get(auth, link.url);

      expect(again.status).toBe(302);
      expect(again.headers.get("location")).toBe(`${ERROR_CALLBACK_URL}?error=INVALID_TOKEN`);
      expect(sessionCookie(again)).toBeUndefined();
    });

    // 1.4 answered EXPIRED_TOKEN here; 1.7 sends INVALID_TOKEN for expired, used and unknown links
    // alike, and `apps/web-hono/src/components/account/copy.ts` maps only that code.
    it("refuses an expired link with INVALID_TOKEN (the code /login maps)", async () => {
      const { auth, sent } = buildAuth();
      await post(auth, "/sign-in/magic-link", {
        email: "ana@example.com",
        callbackURL: CALLBACK_URL,
        errorCallbackURL: ERROR_CALLBACK_URL,
      });
      vi.setSystemTime(Date.now() + MAGIC_LINK_EXPIRES_IN_SECONDS * 1000 + 1000);
      const res = await get(auth, sent[0]!.url);

      expect(res.status).toBe(302);
      expect(res.headers.get("location")).toBe(`${ERROR_CALLBACK_URL}?error=INVALID_TOKEN`);
      expect(sessionCookie(res)).toBeUndefined();
    });

    // Since 1.7 a request that carries an untrusted Origin is refused even without a cookie (1.4
    // sent the email). The web app calls through its same-origin proxy, so its Origin is
    // CORS_ORIGIN; a web origin missing from CORS_ORIGIN now fails here.
    it("accepts the web origin and refuses another origin or a callback URL on one", async () => {
      const { auth, sent } = buildAuth();
      const trusted = await post(
        auth,
        "/sign-in/magic-link",
        { email: "ana@example.com", callbackURL: CALLBACK_URL },
        { origin: WEB_ORIGIN },
      );
      const untrusted = await post(
        auth,
        "/sign-in/magic-link",
        { email: "ana@example.com", callbackURL: CALLBACK_URL },
        { origin: "https://evil.example" },
      );
      const untrustedCallback = await post(auth, "/sign-in/magic-link", {
        email: "ana@example.com",
        callbackURL: "https://evil.example/steal",
      });

      expect(trusted.status).toBe(200);
      expect(untrusted.status).toBe(403);
      expect(untrustedCallback.status).toBe(403);
      expect(sent).toHaveLength(1);
    });

    it("refuses a signed-in request from an untrusted origin or with no origin", async () => {
      const { auth, db, sent } = buildAuth();
      const { verifyRes } = await signInWithMagicLink(auth, sent, "ana@example.com");
      const cookie = cookieHeader(verifyRes);
      const forged = await post(auth, "/sign-out", {}, { cookie, origin: "https://evil.example" });
      const noOrigin = await post(auth, "/sign-out", {}, { cookie });

      expect(forged.status).toBe(403);
      expect(noOrigin.status).toBe(403);
      expect(db.session).toHaveLength(1);
      const real = await post(auth, "/sign-out", {}, { cookie, origin: WEB_ORIGIN });
      expect(real.status).toBe(200);
      expect(db.session).toHaveLength(0);
    });
  });

  describe("session", () => {
    it("returns the customSession shape from get-session", async () => {
      const { auth, sent } = buildAuth();
      const { verifyRes } = await signInWithMagicLink(auth, sent, "ana@example.com");
      const res = await get(auth, `${BASE_URL}/api/auth/get-session`, {
        cookie: cookieHeader(verifyRes),
      });
      const body = (await res.json()) as {
        user: Record<string, unknown>;
        session: Record<string, unknown>;
      };

      expect(res.status).toBe(200);
      expect(Object.keys(body).sort()).toEqual(["session", "user"]);
      // `image` is null in Postgres, so it is sent; the memory adapter leaves it out instead.
      expect(
        Object.keys(body.user)
          .filter((key) => key !== "image")
          .sort(),
      ).toEqual(["createdAt", "email", "emailVerified", "id", "name", "updatedAt"]);
      expect(Object.keys(body.session).sort()).toEqual([
        "createdAt",
        "expiresAt",
        "id",
        "ipAddress",
        "token",
        "updatedAt",
        "userAgent",
        "userId",
      ]);
      expect(body.user).toMatchObject({ email: "ana@example.com", emailVerified: true });
      expect(body.session.userId).toBe(body.user.id);
    });

    it("issues a 30-day session cookie that is HttpOnly, Secure and SameSite=None", async () => {
      const { auth, db, sent } = buildAuth();
      const { verifyRes } = await signInWithMagicLink(auth, sent, "ana@example.com");
      const cookie = sessionCookie(verifyRes) ?? "";

      expect(cookie).toMatch(/; HttpOnly/i);
      expect(cookie).toMatch(/; Secure/i);
      expect(cookie).toMatch(/; SameSite=None/i);
      expect(cookie).toMatch(new RegExp(`; Max-Age=${SESSION_EXPIRES_IN_SECONDS}`, "i"));
      const expiresAt = new Date(db.session[0]?.expiresAt as Date).getTime();
      expect(Math.abs(expiresAt - Date.now() - SESSION_EXPIRES_IN_SECONDS * 1000)).toBeLessThan(
        60_000,
      );
    });

    it("answers null without a session", async () => {
      const { auth } = buildAuth();
      const res = await get(auth, `${BASE_URL}/api/auth/get-session`);

      expect(res.status).toBe(200);
      expect(await res.json()).toBeNull();
    });

    it("signs out: the session row is deleted and get-session answers null", async () => {
      const { auth, db, sent } = buildAuth();
      const { verifyRes } = await signInWithMagicLink(auth, sent, "ana@example.com");
      const cookie = cookieHeader(verifyRes);
      const out = await post(auth, "/sign-out", {}, { cookie, origin: WEB_ORIGIN });

      expect(out.status).toBe(200);
      expect(await out.json()).toEqual({ success: true });
      expect(db.session).toHaveLength(0);
      const browserCookies = applySetCookies(cookie, out);
      expect(browserCookies).toBe("");
      const after = await get(auth, `${BASE_URL}/api/auth/get-session`, {
        cookie: browserCookies,
      });
      expect(await after.json()).toBeNull();
      // A copy of the old session token alone (no cached session cookie) no longer works.
      const stolen = cookie.split("; ").find((c) => c.startsWith("better-auth.session_token="));
      const replay = await get(auth, `${BASE_URL}/api/auth/get-session`, { cookie: stolen ?? "" });
      expect(await replay.json()).toBeNull();
    });
  });

  describe("OAuth providers", () => {
    async function startSocial(auth: Auth, provider: string) {
      return post(auth, "/sign-in/social", {
        provider,
        callbackURL: CALLBACK_URL,
        errorCallbackURL: ERROR_CALLBACK_URL,
      });
    }

    it("sends Google sign-in to Google's consent screen with PKCE and state", async () => {
      const { auth } = buildAuth({ social: OAUTH_ENV });
      const res = await startSocial(auth, "google");
      const body = (await res.json()) as { url: string; redirect: boolean };

      expect(res.status).toBe(200);
      expect(body.redirect).toBe(true);
      const url = new URL(body.url);
      expect(url.origin + url.pathname).toBe("https://accounts.google.com/o/oauth2/v2/auth");
      expect(url.searchParams.get("client_id")).toBe(OAUTH_ENV.GOOGLE_CLIENT_ID);
      expect(url.searchParams.get("redirect_uri")).toBe(`${BASE_URL}/api/auth/callback/google`);
      expect(url.searchParams.get("response_type")).toBe("code");
      expect(url.searchParams.get("scope")?.split(" ").sort()).toEqual([
        "email",
        "openid",
        "profile",
      ]);
      expect(url.searchParams.get("state")).toBeTruthy();
      expect(url.searchParams.get("code_challenge_method")).toBe("S256");
      expect(url.searchParams.get("code_challenge")).toBeTruthy();
    });

    it("sends Apple sign-in to appleid.apple.com with a form_post callback", async () => {
      const { auth } = buildAuth({ social: OAUTH_ENV });
      const res = await startSocial(auth, "apple");
      const body = (await res.json()) as { url: string };

      expect(res.status).toBe(200);
      const url = new URL(body.url);
      expect(url.origin).toBe(APPLE_ID_ORIGIN);
      expect(url.searchParams.get("client_id")).toBe(OAUTH_ENV.APPLE_CLIENT_ID);
      expect(url.searchParams.get("redirect_uri")).toBe(`${BASE_URL}/api/auth/callback/apple`);
      expect(url.searchParams.get("response_mode")).toBe("form_post");
      expect(url.searchParams.get("state")).toBeTruthy();
    });

    it("refuses a provider that is not configured with PROVIDER_NOT_FOUND", async () => {
      const { auth } = buildAuth({ social: { GOOGLE_CLIENT_ID: "only-an-id" } });
      for (const provider of ["google", "apple", "github"]) {
        const res = await startSocial(auth, provider);
        expect(res.status, provider).toBe(404);
        expect(await res.json()).toMatchObject({ code: "PROVIDER_NOT_FOUND" });
      }
    });

    it("sends an OAuth callback with a forged state back to the error page, not a session", async () => {
      const { auth } = buildAuth({ social: OAUTH_ENV });
      const res = await get(
        auth,
        `${BASE_URL}/api/auth/callback/google?code=forged-code&state=forged-state`,
      );

      expect(res.status).toBe(302);
      expect(res.headers.get("location")).toMatch(/[?&]error=/);
      expect(sessionCookie(res)).toBeUndefined();
    });
  });

  describe("email + password (test-only switch, ADR-0058)", () => {
    it("is refused when the switch is off, which is how every deployed host runs", async () => {
      const { auth, db } = buildAuth();
      const signUp = await post(auth, "/sign-up/email", {
        email: "ana@example.com",
        password: "correct horse battery",
        name: "Ana",
      });
      const signIn = await post(auth, "/sign-in/email", {
        email: "ana@example.com",
        password: "correct horse battery",
      });

      expect(signUp.status).toBe(400);
      expect(signIn.status).toBe(400);
      expect(db.user).toHaveLength(0);
    });

    it("signs up with a session cookie when the switch is on (integration tests)", async () => {
      const { auth } = buildAuth({ emailPassword: true });
      const res = await post(auth, "/sign-up/email", {
        email: "ana@example.com",
        password: "password12345",
        name: "Ana",
      });

      expect(res.status).toBe(200);
      expect(sessionCookie(res)).toBeDefined();
    });

    it("verifies a password stored in the existing scrypt salt:hash format", async () => {
      const { auth, db } = buildAuth({ emailPassword: true });
      const now = new Date();
      db.user.push({
        id: "user-1",
        name: "Ana",
        email: "ana@example.com",
        emailVerified: true,
        image: null,
        createdAt: now,
        updatedAt: now,
      });
      db.account.push({
        id: "account-1",
        accountId: "user-1",
        providerId: "credential",
        userId: "user-1",
        password: STORED_PASSWORD_HASH,
        createdAt: now,
        updatedAt: now,
      });

      const right = await post(auth, "/sign-in/email", {
        email: "ana@example.com",
        password: "correct horse battery",
      });
      const wrong = await post(auth, "/sign-in/email", {
        email: "ana@example.com",
        password: "wrong horse battery",
      });

      expect(right.status).toBe(200);
      expect(sessionCookie(right)).toBeDefined();
      expect(wrong.status).toBe(401);
      expect(await wrong.json()).toMatchObject({ code: "INVALID_EMAIL_OR_PASSWORD" });
    });
  });
});

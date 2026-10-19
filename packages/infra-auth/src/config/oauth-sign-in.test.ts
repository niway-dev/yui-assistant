/**
 * In-process OAuth harness: a real better-auth instance on the in-memory adapter, built with Yui's
 * own provider builder and `account` options. Global `fetch` is replaced so the only calls that
 * succeed are the providers' token and profile endpoints, answered with fake tokens. Each test
 * drives `/sign-in/social`, reads `state` from the returned URL and calls the callback with that
 * state and the cookies the first response set, as a browser would.
 *
 * This pins better-auth's own ordering (state, token exchange, user lookup, linking, session), so a
 * version upgrade that changes it fails here instead of in production.
 */
import { betterAuth } from "better-auth";
import { memoryAdapter } from "better-auth/adapters/memory";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { accountOptions } from "./account";
import { buildSocialProviders } from "./social-providers";

const BASE_URL = "http://localhost:3001";
const GOOGLE_TOKEN_URL = "https://oauth2.googleapis.com/token";
const GITHUB_TOKEN_URL = "https://github.com/login/oauth/access_token";
const FAKE_ACCESS_TOKEN = "fake-access-token";
const FAKE_REFRESH_TOKEN = "fake-refresh-token";

type Row = Record<string, unknown>;
type Db = { user: Row[]; session: Row[]; account: Row[]; verification: Row[] };

type GoogleClaims = { sub: string; email: string; email_verified: boolean; name?: string };
type GitHubProfile = { id: number; login: string; name: string; email: string; verified: boolean };

let db: Db;
let googleClaims: GoogleClaims;
let githubProfile: GitHubProfile;

const base64url = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url");

/** An unsigned-looking JWT: better-auth decodes the id_token from the token endpoint, never verifies it. */
function fakeIdToken(claims: GoogleClaims): string {
  const payload = { iss: "https://accounts.google.com", aud: "google-client-id", ...claims };
  return `${base64url({ alg: "RS256", typ: "JWT" })}.${base64url(payload)}.signature`;
}

const json = (body: unknown) =>
  new Response(JSON.stringify(body), { headers: { "content-type": "application/json" } });

function fakeProviderFetch(input: RequestInfo | URL): Promise<Response> {
  const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
  if (url.startsWith(GOOGLE_TOKEN_URL)) {
    return Promise.resolve(
      json({
        access_token: FAKE_ACCESS_TOKEN,
        refresh_token: FAKE_REFRESH_TOKEN,
        id_token: fakeIdToken(googleClaims),
        token_type: "Bearer",
        expires_in: 3600,
        scope: "openid email profile",
      }),
    );
  }
  if (url.startsWith(GITHUB_TOKEN_URL)) {
    return Promise.resolve(
      json({
        access_token: FAKE_ACCESS_TOKEN,
        token_type: "bearer",
        scope: "read:user,user:email",
      }),
    );
  }
  if (url === "https://api.github.com/user") {
    const { id, login, name, email } = githubProfile;
    return Promise.resolve(json({ id, login, name, email, avatar_url: null }));
  }
  if (url === "https://api.github.com/user/emails") {
    const { email, verified } = githubProfile;
    return Promise.resolve(json([{ email, primary: true, verified }]));
  }
  return Promise.reject(new Error(`Unexpected network call in the OAuth harness: ${url}`));
}

function createAuth() {
  return betterAuth({
    baseURL: BASE_URL,
    secret: "test-secret-that-is-at-least-thirty-two-characters",
    database: memoryAdapter(db),
    account: accountOptions,
    socialProviders: buildSocialProviders({
      GOOGLE_CLIENT_ID: "google-client-id",
      GOOGLE_CLIENT_SECRET: "google-client-secret",
      GITHUB_CLIENT_ID: "github-client-id",
      GITHUB_CLIENT_SECRET: "github-client-secret",
    }),
    logger: { disabled: true },
  });
}

type Auth = ReturnType<typeof createAuth>;

/** Collects `Set-Cookie` values into one `Cookie` header, like a browser would send back. */
function cookieHeader(response: Response, previous = ""): string {
  const jar = new Map<string, string>();
  for (const pair of previous.split("; ").filter(Boolean)) {
    const [name, ...rest] = pair.split("=");
    jar.set(name!, rest.join("="));
  }
  for (const cookie of response.headers.getSetCookie()) {
    const [pair] = cookie.split(";");
    const [name, ...rest] = pair!.split("=");
    jar.set(name!, rest.join("="));
  }
  return [...jar].map(([name, value]) => `${name}=${value}`).join("; ");
}

async function startSignIn(auth: Auth, provider: "google" | "github") {
  const response = await auth.handler(
    new Request(`${BASE_URL}/api/auth/sign-in/social`, {
      method: "POST",
      headers: { "content-type": "application/json", origin: BASE_URL },
      body: JSON.stringify({ provider, callbackURL: "/dashboard", errorCallbackURL: "/login" }),
    }),
  );
  expect(response.status).toBe(200);
  const { url } = (await response.json()) as { url: string };
  const authorizationURL = new URL(url);
  return {
    authorizationURL,
    state: authorizationURL.searchParams.get("state")!,
    cookies: cookieHeader(response),
  };
}

/** Runs the redirect flow to the callback; returns where the browser is sent. */
async function signInWith(auth: Auth, provider: "google" | "github", query = "code=fake-code") {
  const { state, cookies } = await startSignIn(auth, provider);
  const response = await auth.handler(
    new Request(`${BASE_URL}/api/auth/callback/${provider}?${query}&state=${state}`, {
      headers: { cookie: cookies },
    }),
  );
  return {
    status: response.status,
    location: new URL(response.headers.get("location") ?? "", BASE_URL),
    cookies: cookieHeader(response, cookies),
  };
}

function existingUser(email: string, emailVerified: boolean): Row {
  const now = new Date();
  const user = {
    id: `user-${email}`,
    email,
    name: "Existing name",
    image: null,
    emailVerified,
    createdAt: now,
    updatedAt: now,
  };
  db.user.push(user);
  return user;
}

beforeEach(() => {
  db = { user: [], session: [], account: [], verification: [] };
  googleClaims = {
    sub: "google-sub-1",
    email: "ana@example.com",
    email_verified: true,
    name: "Ana",
  };
  githubProfile = {
    id: 4242,
    login: "ana",
    name: "Ana",
    email: "ana@example.com",
    verified: true,
  };
  vi.stubGlobal("fetch", vi.fn(fakeProviderFetch));
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("Google authorization request", () => {
  it("asks to choose an account, for the default scopes, back on the web origin", async () => {
    const { authorizationURL } = await startSignIn(createAuth(), "google");
    expect(authorizationURL.origin + authorizationURL.pathname).toBe(
      "https://accounts.google.com/o/oauth2/v2/auth",
    );
    expect(authorizationURL.searchParams.get("prompt")).toBe("select_account");
    expect(authorizationURL.searchParams.get("scope")!.split(" ").sort()).toEqual([
      "email",
      "openid",
      "profile",
    ]);
    expect(authorizationURL.searchParams.get("redirect_uri")).toBe(
      `${BASE_URL}/api/auth/callback/google`,
    );
  });
});

describe("Google sign-in", () => {
  it("creates one verified user with one Google account for a new email", async () => {
    const result = await signInWith(createAuth(), "google");

    expect(result.status).toBe(302);
    expect(result.location.pathname).toBe("/dashboard");
    expect(db.user).toHaveLength(1);
    expect(db.user[0]).toMatchObject({
      email: "ana@example.com",
      emailVerified: true,
      name: "Ana",
    });
    expect(db.account).toHaveLength(1);
    expect(db.account[0]).toMatchObject({
      providerId: "google",
      accountId: "google-sub-1",
      userId: db.user[0]!.id,
    });
    expect(db.session).toHaveLength(1);
  });

  it("stores the access and refresh tokens encrypted, and decrypts them for the server", async () => {
    const auth = createAuth();
    const { cookies } = await signInWith(auth, "google");
    const account = db.account[0]!;

    expect(account.accessToken).toEqual(expect.any(String));
    expect(account.accessToken).not.toBe(FAKE_ACCESS_TOKEN);
    expect(account.refreshToken).not.toBe(FAKE_REFRESH_TOKEN);
    expect(String(account.accessToken)).not.toContain(FAKE_ACCESS_TOKEN);
    // better-auth keeps the id_token as Google sent it (the privacy policy says so).
    expect(account.idToken).toBe(fakeIdToken(googleClaims));

    const { accessToken } = await auth.api.getAccessToken({
      body: { accountId: String(account.id) },
      headers: new Headers({ cookie: cookies }),
    });
    expect(accessToken).toBe(FAKE_ACCESS_TOKEN);
  });

  it("signs a returning Google user into the same account without a second row", async () => {
    const auth = createAuth();
    await signInWith(auth, "google");
    const second = await signInWith(auth, "google");

    expect(second.location.pathname).toBe("/dashboard");
    expect(db.user).toHaveLength(1);
    expect(db.account).toHaveLength(1);
  });

  it("joins an existing verified user with the same email, keeping their name", async () => {
    const user = existingUser("ana@example.com", true);
    const result = await signInWith(createAuth(), "google");

    expect(result.location.pathname).toBe("/dashboard");
    expect(db.user).toHaveLength(1);
    expect(db.account).toEqual([
      expect.objectContaining({ providerId: "google", userId: user.id }),
    ]);
    expect(db.user[0]).toMatchObject({ name: "Existing name" });
  });

  it("refuses to join an existing user whose email was never verified here", async () => {
    existingUser("ana@example.com", false);
    const result = await signInWith(createAuth(), "google");

    expect(result.location.pathname).toBe("/login");
    expect(result.location.searchParams.get("error")).toBe("account_not_linked");
    expect(db.account).toHaveLength(0);
    expect(db.session).toHaveLength(0);
  });

  it("refuses to join an existing user when Google does not vouch for the email", async () => {
    existingUser("ana@example.com", true);
    googleClaims = { ...googleClaims, email_verified: false };
    const result = await signInWith(createAuth(), "google");

    expect(result.location.pathname).toBe("/login");
    expect(result.location.searchParams.get("error")).toBe("account_not_linked");
    expect(db.account).toHaveLength(0);
    expect(db.session).toHaveLength(0);
  });

  it("sends a cancelled consent back to the error page as access_denied", async () => {
    const result = await signInWith(createAuth(), "google", "error=access_denied");

    expect(result.location.pathname).toBe("/login");
    expect(result.location.searchParams.get("error")).toBe("access_denied");
    expect(db.user).toHaveLength(0);
    expect(vi.mocked(fetch)).not.toHaveBeenCalled();
  });

  it("refuses a callback whose state cookie is missing", async () => {
    const auth = createAuth();
    const { state } = await startSignIn(auth, "google");
    const response = await auth.handler(
      new Request(`${BASE_URL}/api/auth/callback/google?code=fake-code&state=${state}`),
    );

    expect(response.status).toBe(302);
    expect(response.headers.get("location")).toContain("error=");
    expect(db.user).toHaveLength(0);
  });

  it("closes sign-in with a client-supplied Google id token", async () => {
    const response = await createAuth().handler(
      new Request(`${BASE_URL}/api/auth/sign-in/social`, {
        method: "POST",
        headers: { "content-type": "application/json", origin: BASE_URL },
        body: JSON.stringify({ provider: "google", idToken: { token: fakeIdToken(googleClaims) } }),
      }),
    );

    expect(response.status).toBe(404);
    expect(await response.json()).toMatchObject({ code: "ID_TOKEN_NOT_SUPPORTED" });
    expect(db.user).toHaveLength(0);
    expect(vi.mocked(fetch)).not.toHaveBeenCalled();
  });
});

describe("GitHub sign-in", () => {
  it("creates a verified user with a GitHub account, token encrypted", async () => {
    const { authorizationURL } = await startSignIn(createAuth(), "github");
    expect(authorizationURL.origin + authorizationURL.pathname).toBe(
      "https://github.com/login/oauth/authorize",
    );
    expect(authorizationURL.searchParams.get("redirect_uri")).toBe(
      `${BASE_URL}/api/auth/callback/github`,
    );

    const result = await signInWith(createAuth(), "github");

    expect(result.location.pathname).toBe("/dashboard");
    expect(db.user).toEqual([
      expect.objectContaining({ email: "ana@example.com", emailVerified: true }),
    ]);
    expect(db.account).toEqual([
      expect.objectContaining({ providerId: "github", accountId: "4242" }),
    ]);
    expect(db.account[0]!.accessToken).not.toBe(FAKE_ACCESS_TOKEN);
  });

  it("joins the user who already signed in with Google on the same verified email", async () => {
    const auth = createAuth();
    await signInWith(auth, "google");
    await signInWith(auth, "github");

    expect(db.user).toHaveLength(1);
    expect(db.account.map((a) => a.providerId).sort()).toEqual(["github", "google"]);
  });

  it("refuses to join an existing user through an unverified GitHub email", async () => {
    existingUser("ana@example.com", true);
    githubProfile = { ...githubProfile, verified: false };
    const result = await signInWith(createAuth(), "github");

    expect(result.location.searchParams.get("error")).toBe("account_not_linked");
    expect(db.account).toHaveLength(0);
  });
});

/**
 * The app in process: `convex-test` runs `http.ts`, `auth.ts` and the Better Auth component. The
 * only fakes are network services (Resend, Google's token endpoint) and the console, so tests can
 * assert what reaches them.
 */
/// <reference types="vite/client" />
import { register } from "@convex-dev/better-auth/test";
import { convexTest } from "convex-test";
import { register as registerAdminKit } from "niway-admin-kit-convex/test";
import { afterEach, beforeEach, expect, vi } from "vitest";

import { components } from "../convex/_generated/api";
import { createAuth } from "../convex/auth";
import schema from "../convex/schema";

const modules = import.meta.glob("../convex/**/*.{ts,js}");

export const SITE = "https://askyui.app";
export const BETTER_AUTH_SECRET = "test-secret-test-secret-test-secret-0123";
export const PROXY_SECRET = "test-proxy-secret-test-proxy-secret-0123";
export const ADMIN_KIT_SECRET = "test-admin-kit-secret-test-admin-kit-0123";
export const ADMIN_KIT_TOKEN = "test-admin-kit-token-test-admin-kit-0123";

export const BASE_ENV = {
  BETTER_AUTH_URL: SITE,
  BETTER_AUTH_SECRET,
  PROXY_SECRET,
  ADMIN_KIT_SECRET,
  ADMIN_KIT_TOKEN: "",
  ADMIN_EMAILS: "",
  CORS_ORIGIN: "",
  GOOGLE_CLIENT_ID: "",
  GOOGLE_CLIENT_SECRET: "",
  GITHUB_CLIENT_ID: "",
  GITHUB_CLIENT_SECRET: "",
  APPLE_CLIENT_ID: "",
  APPLE_CLIENT_SECRET: "",
  APPLE_APP_BUNDLE_IDENTIFIER: "",
  RESEND_API_KEY: "",
  AUTH_EMAIL_FROM: "",
};

export const EMAIL_ENV = {
  RESEND_API_KEY: "re_test_key",
  AUTH_EMAIL_FROM: "Yui <no-reply@example.test>",
};

export const GOOGLE_ENV = {
  GOOGLE_CLIENT_ID: "google-id",
  GOOGLE_CLIENT_SECRET: "google-secret",
};

export const GITHUB_ENV = {
  GITHUB_CLIENT_ID: "github-id",
  GITHUB_CLIENT_SECRET: "github-secret",
};

export const APPLE_ENV = {
  APPLE_CLIENT_ID: "apple-id",
  APPLE_CLIENT_SECRET: "apple-secret",
  APPLE_APP_BUNDLE_IDENTIFIER: "app.yui.desktop",
};

export interface SentEmail {
  to: string;
  subject: string;
  text: string;
}

export const network = {
  emails: [] as SentEmail[],
  logs: [] as string[],
};

export function setupTestDeployment(env: Record<string, string> = {}) {
  beforeEach(() => {
    network.emails = [];
    network.logs = [];
    // Vitest sets `TEST`, which turns Better Auth's origin checks off just as NODE_ENV=test does.
    for (const [name, value] of Object.entries({ TEST: "", ...BASE_ENV, ...env })) {
      vi.stubEnv(name, value);
    }
    for (const method of ["log", "warn", "error", "info"] as const) {
      vi.spyOn(console, method).mockImplementation((...args: unknown[]) => {
        network.logs.push(args.map((arg) => String(arg)).join(" "));
      });
    }
    vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input instanceof Request ? input.url : input);
      if (url === "https://api.resend.com/emails") {
        const body = JSON.parse(String(init?.body)) as {
          to: string | string[];
          subject: string;
          text: string;
        };
        network.emails.push({
          to: Array.isArray(body.to) ? body.to.join(", ") : String(body.to),
          subject: body.subject,
          text: body.text,
        });
        return Response.json({ id: `email-${network.emails.length}` });
      }
      throw new Error(`unexpected network call in a test: ${url}`);
    });
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });
}

export function deployment() {
  const t = convexTest(schema, modules);
  register(t);
  registerAdminKit(t);
  return t;
}
export type Deployment = ReturnType<typeof deployment>;

export interface CallOptions {
  body?: object;
  method?: string;
  /** `null` sends no Origin header. */
  origin?: string | null;
  headers?: Record<string, string>;
  /** Overrides the trusted client IP header. `null` omits it. */
  ip?: string | null;
  /** Overrides `X-Yui-Proxy-Secret`. `null` omits it. */
  proxySecret?: string | null;
}

/** A browser: keeps cookies, sends Origin and proxy headers, has one client IP. */
export function browser(t: Deployment, ip: string | null = "203.0.113.10") {
  const jar = new Map<string, string>();
  const cookie = () => [...jar].map(([name, value]) => `${name}=${value}`).join("; ");

  async function request(path: string, options: CallOptions = {}): Promise<Response> {
    const origin = options.origin === undefined ? SITE : options.origin;
    const clientIp = options.ip === undefined ? ip : options.ip;
    const proxySecret = options.proxySecret === undefined ? PROXY_SECRET : options.proxySecret;
    const headers: Record<string, string> = {
      "content-type": "application/json",
      ...(origin === null ? {} : { origin }),
      ...(clientIp === null ? {} : { "x-yui-client-ip": clientIp }),
      ...(proxySecret === null ? {} : { "x-yui-proxy-secret": proxySecret }),
      ...(jar.size > 0 ? { cookie: cookie() } : {}),
      ...options.headers,
    };
    const response = await t.fetch(path, {
      method: options.method ?? (options.body ? "POST" : "GET"),
      headers,
      ...(options.body ? { body: JSON.stringify(options.body) } : {}),
    });
    for (const raw of response.headers.getSetCookie()) {
      const pair = raw.split(";")[0]!;
      const index = pair.indexOf("=");
      const name = pair.slice(0, index);
      const value = pair.slice(index + 1);
      if (/max-age=0/i.test(raw) || value === "") jar.delete(name);
      else jar.set(name, value);
    }
    return response;
  }

  return {
    request,
    call: (path: string, options: CallOptions = {}) =>
      request(path.startsWith("/api/") ? path : `/api/auth${path}`, options),
    cookie,
    get: (suffix: string) => [...jar].find(([name]) => name.endsWith(suffix))?.[1],
  };
}
export type Browser = ReturnType<typeof browser>;

type Model = "user" | "account" | "session" | "verification";
type Row = Record<string, unknown> & { _id: string };

/** Rows of a Better Auth table, which lives in the component. */
export async function authRows(t: Deployment, model: Model): Promise<Row[]> {
  const result = (await t.run((ctx) =>
    ctx.runQuery(components.betterAuth.adapter.findMany, {
      model,
      paginationOpts: { cursor: null, numItems: 500 },
    }),
  )) as { page: Row[] };
  return result.page;
}

export async function userByEmail(t: Deployment, email: string): Promise<Row> {
  const user = (await authRows(t, "user")).find((row) => row.email === email);
  if (!user) throw new Error(`no user ${email}`);
  return user;
}

/** Inserts a Better Auth user directly for tests that do not exercise sign-in. */
export async function seedUser(t: Deployment, email: string, name = "Test User") {
  await t.run(async (ctx) => {
    const context = await createAuth(ctx).$context;
    await context.internalAdapter.createUser(
      {
        email,
        name,
        emailVerified: true,
      },
      { method: "admin" },
    );
  });
  return userByEmail(t, email);
}

export async function deleteAuthUser(t: Deployment, userId: string): Promise<void> {
  await t.run(async (ctx) => {
    const context = await createAuth(ctx).$context;
    await context.internalAdapter.deleteUser(userId);
  });
}

/** Sends a magic link through the real HTTP route and returns the URL from the emailed text. */
export async function requestMagicLink(
  t: Deployment,
  email: string,
  options: CallOptions & { browser?: Browser } = {},
): Promise<{ client: Browser; url: string }> {
  const { browser: existingClient, ...callOptions } = options;
  const client = existingClient ?? browser(t);
  const before = network.emails.length;
  const response = await client.call("/sign-in/magic-link", {
    ...callOptions,
    body: { email, callbackURL: "/dashboard" },
  });
  expect(response.status).toBe(200);
  const emailMessage = network.emails[before];
  if (!emailMessage) throw new Error("no magic-link email was sent");
  const url = emailMessage.text.match(/https?:\/\/\S+/)?.[0];
  if (!url) throw new Error(`no URL in magic-link email: ${emailMessage.text}`);
  return { client, url };
}

/** Completes the magic link and returns the signed bearer token the bearer plugin exposes. */
export async function signInWithMagicLink(t: Deployment, email: string) {
  const client = browser(t);
  const { url } = await requestMagicLink(t, email, { browser: client });
  const parsed = new URL(url);
  const verify = await client.request(`${parsed.pathname}${parsed.search}`, { origin: null });
  const signedToken = verify.headers.get("set-auth-token");
  if (!signedToken) throw new Error("magic-link verification did not return set-auth-token");
  return { client, verify, signedToken };
}

import { QueryClient } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";

const getAuthSession = vi.fn();
vi.mock("@/lib/auth/get-auth-session", () => ({ getAuthSession: () => getAuthSession() }));
vi.mock("@/lib/auth/auth-client", () => ({ authClient: { signOut: vi.fn() } }));

import { Route as AccountRoute } from "@/routes/account";
import { Route as LayoutRoute } from "@/routes/dashboard";
import { Route as IndexRoute } from "@/routes/dashboard/index";
import { Route as LoginRoute } from "@/routes/login";
import { Route as PrivacyRoute } from "@/routes/privacy";
import { Route as TermsRoute } from "@/routes/terms";

type Loader = (ctx: Record<string, unknown>) => unknown;
// One query cache per test, as one per page load in the app; `run` shares it between calls.
let queryClient: QueryClient;
const run = (route: { options: object }, ctx: Record<string, unknown> = {}) =>
  Promise.resolve()
    .then(() =>
      (route.options as { beforeLoad: Loader }).beforeLoad({ context: { queryClient }, ...ctx }),
    )
    .then(
      () => undefined,
      (thrown: unknown) => thrown,
    );
const validate = (route: { options: object }, search: Record<string, unknown>) =>
  (route.options as { validateSearch: (s: Record<string, unknown>) => unknown }).validateSearch(
    search,
  );

beforeEach(() => {
  getAuthSession.mockReset();
  queryClient = new QueryClient({ defaultOptions: { queries: { retryDelay: 0 } } });
});

describe("/dashboard layout guard", () => {
  it("renders on the client only", () => {
    expect((LayoutRoute.options as { ssr?: unknown }).ssr).toBe(false);
  });

  it("redirects a signed-out visitor to /login?next=<path>", async () => {
    getAuthSession.mockResolvedValue(null);
    const thrown = await run(LayoutRoute, { location: { href: "/dashboard/macs" } });
    expect(thrown).toMatchObject({
      options: { to: "/login", search: { next: "/dashboard/macs" } },
    });
  });

  it("keeps the query of the page they were going to", async () => {
    getAuthSession.mockResolvedValue(null);
    const thrown = await run(LayoutRoute, { location: { href: "/dashboard/macs?tab=1" } });
    expect(thrown).toMatchObject({
      options: { search: { next: "/dashboard/macs?tab=1" } },
    });
  });

  it("lets a signed-in visitor through", async () => {
    getAuthSession.mockResolvedValue({ user: { id: "u1" }, session: {} });
    expect(await run(LayoutRoute, { location: { href: "/dashboard" } })).toBeUndefined();
  });

  it("reuses a confirmed session on the next tab change instead of asking again", async () => {
    getAuthSession.mockResolvedValue({ user: { id: "u1" }, session: {} });
    await run(LayoutRoute, { location: { href: "/dashboard/plan" } });
    await run(LayoutRoute, { location: { href: "/dashboard/macs" } });
    expect(getAuthSession).toHaveBeenCalledTimes(1);
  });

  it("asks again after a signed-out answer", async () => {
    getAuthSession.mockResolvedValueOnce(null);
    getAuthSession.mockResolvedValueOnce({ user: { id: "u1" }, session: {} });
    await run(LayoutRoute, { location: { href: "/dashboard" } });
    expect(await run(LayoutRoute, { location: { href: "/dashboard" } })).toBeUndefined();
  });

  it("retries a failed check once and lets a signed-in visitor through", async () => {
    getAuthSession.mockRejectedValueOnce(new Error("Session check failed with status 503"));
    getAuthSession.mockResolvedValueOnce({ user: { id: "u1" }, session: {} });
    expect(await run(LayoutRoute, { location: { href: "/dashboard" } })).toBeUndefined();
  });

  it("never reads a failed check as signed out", async () => {
    getAuthSession.mockRejectedValue(new Error("Session check failed with status 503"));
    const thrown = await run(LayoutRoute, { location: { href: "/dashboard" } });
    expect(thrown).toBeInstanceOf(Error);
    expect(thrown).not.toHaveProperty("options.to", "/login");
  });
});

describe("/dashboard (index)", () => {
  it("redirects to /dashboard/plan", async () => {
    expect(await run(IndexRoute)).toMatchObject({ options: { to: "/dashboard/plan" } });
  });
});

describe("/login", () => {
  it("accepts signup mode and a same-origin next", () => {
    expect(validate(LoginRoute, { mode: "signup", next: "/dashboard/macs" })).toEqual({
      mode: "signup",
      next: "/dashboard/macs",
    });
    expect(validate(LoginRoute, { mode: "other" })).toEqual({});
  });

  it("keeps a short error code from better-auth and drops anything else", () => {
    expect(validate(LoginRoute, { error: "access_denied" })).toEqual({ error: "access_denied" });
    expect(validate(LoginRoute, { error: "x".repeat(65) })).toEqual({});
    expect(validate(LoginRoute, { error: 42 })).toEqual({});
  });

  it("drops an absolute or protocol-relative next", () => {
    expect(validate(LoginRoute, { next: "https://evil.test" })).toEqual({});
    expect(validate(LoginRoute, { next: "//evil.test" })).toEqual({});
  });

  it("redirects a signed-in visitor to /dashboard, or to their safe next", async () => {
    getAuthSession.mockResolvedValue({ user: { id: "u1" }, session: {} });
    expect(await run(LoginRoute, { search: {} })).toMatchObject({
      options: { href: "/dashboard" },
    });
    expect(await run(LoginRoute, { search: { next: "/dashboard/macs" } })).toMatchObject({
      options: { href: "/dashboard/macs" },
    });
  });

  it("shows the page to a signed-out visitor", async () => {
    getAuthSession.mockResolvedValue(null);
    expect(await run(LoginRoute, { search: {} })).toBeUndefined();
  });
});

describe.each([
  ["/terms", TermsRoute, "Terms of Service · Yui"],
  ["/privacy", PrivacyRoute, "Privacy Policy · Yui"],
] as const)("%s (legal page)", (path, route, title) => {
  type Head = () => { meta: Array<Record<string, string>>; links: Array<Record<string, string>> };
  const options = route.options as unknown as { beforeLoad?: unknown; ssr?: unknown; head: Head };

  it("is public: no session check, server-rendered", () => {
    expect(options.beforeLoad).toBeUndefined();
    expect(options.ssr).toBeUndefined();
  });

  it("has its title and a canonical URL on askyui.app", () => {
    const head = options.head();
    expect(head.meta).toContainEqual({ title });
    expect(head.links).toContainEqual({ rel: "canonical", href: `https://askyui.app${path}` });
  });
});

describe("/account (legacy URL)", () => {
  it("goes to /login?mode=signup, as the old page defaulted to sign up", async () => {
    expect(await run(AccountRoute, { search: {} })).toMatchObject({
      options: { to: "/login", search: { mode: "signup" }, statusCode: 301 },
    });
  });

  it("?mode=signin goes to plain /login", async () => {
    expect(await run(AccountRoute, { search: { mode: "signin" } })).toMatchObject({
      options: { to: "/login", search: {}, statusCode: 301 },
    });
  });

  it("keeps next across the redirect and drops an unsafe one", async () => {
    const search = validate(AccountRoute, { mode: "signin", next: "/dashboard/macs" });
    expect(await run(AccountRoute, { search })).toMatchObject({
      options: { to: "/login", search: { next: "/dashboard/macs" } },
    });
    expect(validate(AccountRoute, { next: "//evil.test" })).toEqual({});
  });
});

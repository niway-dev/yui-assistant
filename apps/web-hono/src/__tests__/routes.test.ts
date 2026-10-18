import { beforeEach, describe, expect, it, vi } from "vitest";

const getAuthSession = vi.fn();
vi.mock("@/lib/auth/get-auth-session", () => ({ getAuthSession: () => getAuthSession() }));
vi.mock("@/lib/auth/auth-client", () => ({ authClient: { signOut: vi.fn() } }));

import { Route as AccountRoute } from "@/routes/account";
import { Route as DashboardRoute } from "@/routes/dashboard";
import { Route as IndexRoute } from "@/routes/index";
import { Route as LoginRoute } from "@/routes/login";
import { Route as LayoutRoute } from "@/routes/_signed-in";
import { Route as PlanRoute } from "@/routes/_signed-in/plan";

type Loader = (ctx: Record<string, unknown>) => unknown;
const run = (route: { options: object }, ctx: Record<string, unknown> = {}) =>
  Promise.resolve()
    .then(() => (route.options as { beforeLoad: Loader }).beforeLoad(ctx))
    .then(
      () => undefined,
      (thrown: unknown) => thrown,
    );
const validate = (route: { options: object }, search: Record<string, unknown>) =>
  (route.options as { validateSearch: (s: Record<string, unknown>) => unknown }).validateSearch(
    search,
  );

beforeEach(() => getAuthSession.mockReset());

describe("/", () => {
  it("sends a signed-in visitor to /plan", async () => {
    getAuthSession.mockResolvedValue({ user: { id: "u1" }, session: {} });
    expect(await run(IndexRoute)).toMatchObject({ options: { to: "/plan" } });
  });

  it("sends a signed-out visitor to /login", async () => {
    getAuthSession.mockResolvedValue(null);
    expect(await run(IndexRoute)).toMatchObject({ options: { to: "/login" } });
  });
});

describe("_signed-in layout guard (/plan, /macs, /billing, /how, /settings)", () => {
  it("redirects a signed-out visitor to /login?next=<path>", async () => {
    getAuthSession.mockResolvedValue(null);
    const thrown = await run(LayoutRoute, { location: { href: "/plan" } });
    expect(thrown).toMatchObject({ options: { to: "/login", search: { next: "/plan" } } });
  });

  it("keeps the query of the page they were going to", async () => {
    getAuthSession.mockResolvedValue(null);
    const thrown = await run(LayoutRoute, { location: { href: "/plan?plan=cloud" } });
    expect(thrown).toMatchObject({ options: { search: { next: "/plan?plan=cloud" } } });
  });

  it("lets a signed-in visitor through", async () => {
    getAuthSession.mockResolvedValue({ user: { id: "u1" }, session: {} });
    expect(await run(LayoutRoute, { location: { href: "/plan" } })).toBeUndefined();
  });
});

describe("/plan", () => {
  it("only accepts license or cloud as the plan param", () => {
    expect(validate(PlanRoute, { plan: "cloud" })).toEqual({ plan: "cloud" });
    expect(validate(PlanRoute, { plan: "gold" })).toEqual({});
  });
});

describe("/login", () => {
  it("accepts signup mode and a same-origin next", () => {
    expect(validate(LoginRoute, { mode: "signup", next: "/plan?plan=license" })).toEqual({
      mode: "signup",
      next: "/plan?plan=license",
    });
    expect(validate(LoginRoute, { mode: "other" })).toEqual({});
  });

  it("drops an absolute or protocol-relative next", () => {
    expect(validate(LoginRoute, { next: "https://evil.test" })).toEqual({});
    expect(validate(LoginRoute, { next: "//evil.test" })).toEqual({});
  });

  it("redirects a signed-in visitor to /plan, or to their safe next", async () => {
    getAuthSession.mockResolvedValue({ user: { id: "u1" }, session: {} });
    expect(await run(LoginRoute, { search: {} })).toMatchObject({ options: { href: "/plan" } });
    expect(await run(LoginRoute, { search: { next: "/macs" } })).toMatchObject({
      options: { href: "/macs" },
    });
  });

  it("shows the page to a signed-out visitor", async () => {
    getAuthSession.mockResolvedValue(null);
    expect(await run(LoginRoute, { search: {} })).toBeUndefined();
  });
});

describe("legacy redirects", () => {
  it("/account goes to /login (sign up, as before) with a permanent redirect", async () => {
    expect(await run(AccountRoute, { search: {} })).toMatchObject({
      options: { to: "/login", search: { mode: "signup" }, statusCode: 301 },
    });
  });

  it("/account?mode=signin goes to plain /login", async () => {
    expect(await run(AccountRoute, { search: { mode: "signin" } })).toMatchObject({
      options: { to: "/login", search: {}, statusCode: 301 },
    });
  });

  it("/dashboard goes to /plan, keeping ?plan=", async () => {
    expect(await run(DashboardRoute, { search: {} })).toMatchObject({
      options: { to: "/plan", search: {}, statusCode: 301 },
    });
    expect(await run(DashboardRoute, { search: { plan: "cloud" } })).toMatchObject({
      options: { to: "/plan", search: { plan: "cloud" }, statusCode: 301 },
    });
  });
});

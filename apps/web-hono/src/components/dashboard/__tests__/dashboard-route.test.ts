import { beforeEach, describe, expect, it, vi } from "vitest";

const getAuthSession = vi.fn();
vi.mock("@/lib/auth/get-auth-session", () => ({ getAuthSession: () => getAuthSession() }));
vi.mock("@/lib/auth/auth-client", () => ({ authClient: { signOut: vi.fn() } }));

import { Route } from "@/routes/dashboard";

const beforeLoad = () => (Route.options.beforeLoad as () => Promise<void>)();

beforeEach(() => getAuthSession.mockReset());

describe("/dashboard guard", () => {
  it("redirects a signed-out visitor to the sign-in page", async () => {
    getAuthSession.mockResolvedValue(null);

    const thrown = await beforeLoad().catch((error: unknown) => error);
    expect(thrown).toMatchObject({ options: { href: "/account?mode=signin" } });
  });

  it("lets a signed-in visitor through", async () => {
    getAuthSession.mockResolvedValue({ user: { id: "u1" }, session: {} });
    await expect(beforeLoad()).resolves.toBeUndefined();
  });

  it("only accepts license or cloud as the plan param", () => {
    const validate = Route.options.validateSearch as (s: Record<string, unknown>) => unknown;
    expect(validate({ plan: "cloud" })).toEqual({ plan: "cloud" });
    expect(validate({ plan: "gold" })).toEqual({});
  });
});

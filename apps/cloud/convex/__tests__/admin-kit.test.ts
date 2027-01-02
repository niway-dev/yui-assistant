import { describe, expect, it, vi } from "vitest";

import {
  ADMIN_KIT_TOKEN,
  authRows,
  deployment,
  EMAIL_ENV,
  seedUser,
  setupTestDeployment,
  signInWithMagicLink,
  userByEmail,
  type Deployment,
} from "../../tests/helpers";

setupTestDeployment(EMAIL_ENV);

const FEATURES_LIST = "/api/admin-kit/features/list";
const FEATURES_SET = "/api/admin-kit/features/set-state";
const FEATURES_GRANT = "/api/admin-kit/features/grant";

async function signInAsConvexIdentity(t: Deployment, email: string) {
  await signInWithMagicLink(t, email);
  const user = await userByEmail(t, email);
  const sessions = await authRows(t, "session");
  const session = sessions.find((row) => row.userId === user._id);
  if (!session) throw new Error(`no session created for ${email}`);
  return {
    user,
    asUser: t.withIdentity({ subject: user._id, email, sessionId: session._id }),
  };
}

describe("Admin Kit on Convex (niway-admin-kit-convex)", () => {
  it("rejects unauthenticated requests with 401", async () => {
    const t = deployment();
    const res = await t.fetch(FEATURES_LIST, { method: "GET" });
    expect(res.status).toBe(401);
  });

  it("rejects authenticated non-admin users with 403", async () => {
    const t = deployment();
    const { asUser } = await signInAsConvexIdentity(t, "regular@example.test");

    const res = await asUser.fetch(FEATURES_LIST, { method: "GET" });
    expect(res.status).toBe(403);
  });

  it("allows an admin listed in ADMIN_EMAILS to list, toggle, and grant features", async () => {
    vi.stubEnv("ADMIN_EMAILS", "owner@example.test");
    const t = deployment();
    const { asUser } = await signInAsConvexIdentity(t, "owner@example.test");
    const target = await seedUser(t, "target@example.test", "Target User");

    const listRes = await asUser.fetch(FEATURES_LIST, { method: "GET" });
    expect(listRes.status).toBe(200);
    const listed = (await listRes.json()) as {
      features: Array<{ key: string; mode: string; default: boolean }>;
    };
    expect(listed.features).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ key: "cloud-sync", mode: "targeted", default: false }),
      ]),
    );

    const setRes = await asUser.fetch(FEATURES_SET, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ key: "cloud-sync", mode: "on", optInAllowed: false }),
    });
    expect(setRes.status).toBe(200);

    const grantRes = await asUser.fetch(FEATURES_GRANT, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ key: "cloud-sync", email: target.email }),
    });
    expect(grantRes.status).toBe(200);
  });

  it("allows operator CLI requests authenticated with ADMIN_KIT_TOKEN", async () => {
    vi.stubEnv("ADMIN_KIT_TOKEN", ADMIN_KIT_TOKEN);
    const t = deployment();

    const wrongRes = await t.fetch(FEATURES_LIST, {
      method: "GET",
      headers: { authorization: "Bearer wrong-token-wrong-token-wrong-token-0000" },
    });
    expect(wrongRes.status).toBe(401);

    const okRes = await t.fetch(FEATURES_LIST, {
      method: "GET",
      headers: { authorization: `Bearer ${ADMIN_KIT_TOKEN}` },
    });
    expect(okRes.status).toBe(200);
    const body = (await okRes.json()) as { features: Array<{ key: string }> };
    expect(body.features.map((f) => f.key)).toContain("cloud-sync");
  });
});

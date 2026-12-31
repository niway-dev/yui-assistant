import { describe, expect, it } from "vitest";

import { getSession } from "../auth";
import { withoutUnsignedBearer } from "../lib/bearer";
import {
  browser,
  deployment,
  EMAIL_ENV,
  setupTestDeployment,
  signInWithMagicLink,
} from "../../tests/helpers";

setupTestDeployment(EMAIL_ENV);

describe("withoutUnsignedBearer", () => {
  const authorization = (value: string) =>
    withoutUnsignedBearer(new Headers({ authorization: value, cookie: "a=1" }));

  it("removes only an unsigned bearer token, and leaves the other headers", () => {
    expect(authorization("Bearer abc").get("authorization")).toBeNull();
    expect(authorization("Bearer abc").get("cookie")).toBe("a=1");
    expect(authorization("Bearer abc.def").get("authorization")).toBe("Bearer abc.def");
    expect(authorization("Basic abc").get("authorization")).toBe("Basic abc");
    expect(authorization("bearer   abc").get("authorization")).toBeNull();
  });

  it("leaves a header that is not a bearer token alone", () => {
    const headers = new Headers({ authorization: "Basic abc" });
    expect(withoutUnsignedBearer(headers)).toBe(headers);
  });
});

describe("bearer tokens through the auth routes", () => {
  it("accepts the signed token from magic-link sign-in and refuses a bare session id", async () => {
    const t = deployment();
    const { signedToken } = await signInWithMagicLink(t, "ada@example.com");
    const bare = signedToken.split(".")[0]!;

    const signed = await browser(t).call("/get-session", {
      headers: { authorization: `Bearer ${signedToken}` },
    });
    expect(((await signed.json()) as { user: { email: string } } | null)?.user.email).toBe(
      "ada@example.com",
    );

    for (const authorization of [
      `Bearer ${bare}`,
      `bearer ${bare}`,
      `BEARER   ${bare}`,
      `Bearer ${bare} `,
    ]) {
      const response = await browser(t).call("/get-session", {
        headers: { authorization },
      });
      expect(await response.json(), authorization).toBeNull();
    }

    const list = await browser(t).call("/list-sessions", {
      headers: { authorization: `Bearer ${bare}` },
    });
    expect(list.status).toBe(401);
  });

  it("refuses a wrong signature", async () => {
    const t = deployment();
    const { signedToken } = await signInWithMagicLink(t, "ada@example.com");
    const bare = signedToken.split(".")[0]!;

    for (const forged of [`${bare}.${btoa("x".repeat(32))}`, `${bare}.`]) {
      const response = await browser(t).call("/get-session", {
        headers: { authorization: `Bearer ${forged}` },
      });
      expect(await response.json()).toBeNull();
    }
  });

  it("applies the same guard to direct auth.api.getSession calls", async () => {
    const t = deployment();
    const { signedToken } = await signInWithMagicLink(t, "ada@example.com");
    const bare = signedToken.split(".")[0]!;

    const signed = await t.run((ctx) =>
      getSession(ctx, new Headers({ authorization: `Bearer ${signedToken}` })),
    );
    expect(signed?.user.email).toBe("ada@example.com");

    const unsigned = await t.run((ctx) =>
      getSession(ctx, new Headers({ authorization: `Bearer ${bare}` })),
    );
    expect(unsigned).toBeNull();
  });
});

import { describe, expect, it } from "vitest";
import { browserSetCookies, readSessionResponse } from "../session-response";

const json = (body: unknown, init?: ResponseInit) =>
  new Response(JSON.stringify(body), { headers: { "content-type": "application/json" }, ...init });

describe("readSessionResponse", () => {
  it("returns the session from a 200", async () => {
    const session = { user: { id: "u1" }, session: { id: "s1" } };
    expect(await readSessionResponse(json(session))).toEqual(session);
  });

  it("returns null when the API answers 200 with no session", async () => {
    expect(await readSessionResponse(json(null))).toBeNull();
  });

  it.each([429, 500, 503])("throws on %i instead of reporting signed out", async (status) => {
    await expect(readSessionResponse(json({}, { status }))).rejects.toThrow(String(status));
  });
});

describe("browserSetCookies", () => {
  it("passes on every cookie Better Auth set, without a Domain", () => {
    const headers = new Headers();
    headers.append(
      "set-cookie",
      "__Secure-better-auth.session_token=a; Max-Age=2592000; Domain=api.example; Path=/",
    );
    headers.append("set-cookie", "__Secure-better-auth.session_data=b; Max-Age=600; Path=/");
    expect(browserSetCookies(new Response(null, { headers }))).toEqual([
      "__Secure-better-auth.session_token=a; Max-Age=2592000; Path=/",
      "__Secure-better-auth.session_data=b; Max-Age=600; Path=/",
    ]);
  });

  it("is empty when nothing was set", () => {
    expect(browserSetCookies(new Response(null))).toEqual([]);
  });
});

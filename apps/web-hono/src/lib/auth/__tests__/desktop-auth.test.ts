import { describe, expect, it } from "vitest";
import {
  decodeDesktopCode,
  desktopAuthPath,
  desktopCallbackUrl,
  encodeDesktopCode,
  parseDesktopQuery,
  validateDesktopSearch,
} from "../desktop-auth";

// What the app's `requestAuth` produces: a 16-character state and a 43-character S256 challenge.
const valid = {
  client_id: "yui-desktop",
  state: "Ab3dEf6hIj9lMn2p",
  code_challenge: "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM",
};

describe("parseDesktopQuery", () => {
  it("accepts the query the Yui app builds", () => {
    expect(parseDesktopQuery(valid)).toEqual(valid);
  });

  it("ignores extra keys", () => {
    expect(parseDesktopQuery({ ...valid, error: "x", next: "/y" })).toEqual(valid);
  });

  it.each([
    ["nothing", {}],
    ["no client_id", { ...valid, client_id: undefined }],
    ["another client_id", { ...valid, client_id: "electron" }],
    ["no state", { ...valid, state: undefined }],
    ["an empty state", { ...valid, state: "" }],
    ["a state with odd characters", { ...valid, state: "abc def<script>" }],
    ["a state that is too short", { ...valid, state: "abc" }],
    ["no code_challenge", { ...valid, code_challenge: undefined }],
    ["a truncated code_challenge", { ...valid, code_challenge: valid.code_challenge.slice(0, 20) }],
    ["a code_challenge with a pad", { ...valid, code_challenge: `${valid.code_challenge}=` }],
    ["values that are not strings", { ...valid, state: 12345678, code_challenge: ["a"] }],
  ])("rejects %s", (_name, search) => {
    expect(parseDesktopQuery(search as Record<string, unknown>)).toBeNull();
  });
});

describe("validateDesktopSearch", () => {
  it("keeps the app's values and a short error code", () => {
    expect(validateDesktopSearch({ ...valid, error: "access_denied", junk: 1 })).toEqual({
      ...valid,
      error: "access_denied",
    });
  });

  it("drops empty, non-string and oversized values", () => {
    expect(
      validateDesktopSearch({
        client_id: "",
        state: ["a"],
        code_challenge: "x".repeat(257),
        error: "e".repeat(65),
      }),
    ).toEqual({});
  });
});

describe("desktopAuthPath", () => {
  it("returns to /auth/desktop with the whole query", () => {
    const path = desktopAuthPath(valid);
    expect(path.startsWith("/auth/desktop?")).toBe(true);
    const params = new URL(path, "https://askyui.app").searchParams;
    expect(Object.fromEntries(params)).toEqual(valid);
  });
});

describe("the code shown to the person", () => {
  const identifier = "aB3dEf6hIj9lMn2pQr5tUv8xYz0AbCdE";

  it("is the plugin's envelope: base64url of JSON { identifier, state }, padded like its cookie", () => {
    const code = encodeDesktopCode(identifier, valid.state);
    // What `@better-auth/electron` writes into the `better-auth.yui-desktop` cookie.
    const pluginCookie = Buffer.from(JSON.stringify({ identifier, state: valid.state }))
      .toString("base64")
      .replaceAll("+", "-")
      .replaceAll("/", "_");
    expect(code).toBe(pluginCookie);
    expect(code).toMatch(/^[A-Za-z0-9_-]+=*$/);
  });

  it("decodes the way the app's client decodes it (decodeURIComponent, then base64url, then JSON)", () => {
    const code = encodeDesktopCode(identifier, valid.state);
    expect(decodeDesktopCode(code)).toEqual({ identifier, state: valid.state });
    // The `#token=` value may arrive URL-encoded (the `=` padding becomes %3D).
    expect(decodeDesktopCode(encodeURIComponent(code))).toEqual({ identifier, state: valid.state });
  });

  it("is not the bare 32-character code, which the 1.7.11 client cannot use", () => {
    expect(identifier).toHaveLength(32);
    expect(decodeDesktopCode(identifier)).toBeNull();
  });

  it("rejects text that is not an envelope", () => {
    expect(decodeDesktopCode("")).toBeNull();
    expect(decodeDesktopCode("!!!")).toBeNull();
    expect(decodeDesktopCode(btoa(JSON.stringify({ identifier: 1, state: "x" })))).toBeNull();
  });

  it("goes into yui://auth/callback#token=", () => {
    const code = encodeDesktopCode(identifier, valid.state);
    expect(desktopCallbackUrl(code)).toBe(`yui://auth/callback#token=${code}`);
  });
});

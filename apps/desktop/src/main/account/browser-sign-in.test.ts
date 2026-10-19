import { describe, expect, it, vi } from "vitest";
import { createBrowserSignIn, type PluginClient } from "./browser-sign-in";

const CODE = Buffer.from(JSON.stringify({ identifier: "abc123", state: "state-1" })).toString(
  "base64url",
);
const SIGNED = "rawtoken.signature%2Bvalue";

type Authenticate = PluginClient["authenticate"];

/** A fake of the plugin client: `authenticate` plays what the real one does with `fetchOptions.onSuccess`. */
function fakePlugin(options: {
  headers?: Record<string, string>;
  result?: Awaited<ReturnType<Authenticate>>;
  throws?: unknown;
}) {
  const requestAuth = vi.fn(async () => {});
  const authenticate = vi.fn<Authenticate>(async (input) => {
    if (options.throws !== undefined) throw options.throws;
    const result = options.result ?? {
      data: { token: "rawtoken", user: { email: "ana@example.com", name: "Ana Quispe" } },
      error: null,
    };
    if (result.error === null) {
      await input.fetchOptions?.onSuccess?.({
        response: new Response("{}", { headers: options.headers ?? { "set-auth-token": SIGNED } }),
      });
    }
    return result;
  });
  return {
    client: { requestAuth, authenticate } satisfies PluginClient,
    requestAuth,
    authenticate,
  };
}

function make(options: Parameters<typeof fakePlugin>[0] = {}) {
  const plugin = fakePlugin(options);
  const clear = vi.fn();
  return { ...plugin, clear, signIn: createBrowserSignIn(plugin.client, { clear }) };
}

describe("begin", () => {
  it("asks the plugin to open the browser", async () => {
    const { signIn, requestAuth } = make();
    await signIn.begin();
    expect(requestAuth).toHaveBeenCalledTimes(1);
  });
});

describe("exchange", () => {
  it("returns the SIGNED token from set-auth-token, not the raw token in the body, and the user", async () => {
    const { signIn, authenticate } = make();
    const result = await signIn.exchange(CODE);

    expect(authenticate).toHaveBeenCalledTimes(1);
    expect(authenticate.mock.calls[0]?.[0].token).toBe(CODE);
    expect(result).toEqual({
      ok: true,
      token: SIGNED,
      user: { email: "ana@example.com", name: "Ana Quispe" },
    });
  });

  it("falls back to the session cookie's value when the header is missing", async () => {
    const { signIn } = make({
      headers: {
        "set-cookie":
          "better-auth.session_token=abc.def%2Bghi; Max-Age=604800; Path=/; HttpOnly; SameSite=Lax",
      },
    });
    const result = await signIn.exchange(CODE);
    expect(result).toMatchObject({ ok: true, token: "abc.def+ghi" });
  });

  it("also reads the __Secure- cookie production sets", async () => {
    const { signIn } = make({
      headers: { "set-cookie": "__Secure-better-auth.session_token=a.b; Path=/; Secure" },
    });
    expect(await signIn.exchange(CODE)).toMatchObject({ ok: true, token: "a.b" });
  });

  it("refuses to use the unsigned body token when no signed token came back", async () => {
    const { signIn } = make({ headers: {} });
    expect(await signIn.exchange(CODE)).toEqual({ ok: false, kind: "unknown" });
  });

  it("clears the plugin's cookie jar after every exchange, success or failure", async () => {
    const ok = make();
    await ok.signIn.exchange(CODE);
    expect(ok.clear).toHaveBeenCalledTimes(1);

    const failed = make({ throws: new TypeError("fetch failed") });
    await failed.signIn.exchange(CODE);
    expect(failed.clear).toHaveBeenCalledTimes(1);

    const refused = make({ result: { data: null, error: { status: 404 } } });
    await refused.signIn.exchange(CODE);
    expect(refused.clear).toHaveBeenCalledTimes(1);
  });

  describe("a value that is not a code", () => {
    it.each([
      ["empty", ""],
      ["a bare 32-character code", "abcdefghijklmnopqrstuvwxyz012345"],
      ["not base64url JSON", "!!!"],
      ["JSON without a state", Buffer.from('{"identifier":"x"}').toString("base64url")],
      [
        "JSON with the wrong types",
        Buffer.from('{"identifier":1,"state":2}').toString("base64url"),
      ],
    ])("%s is rejected without a request", async (_name, value) => {
      const { signIn, authenticate } = make();
      expect(await signIn.exchange(value)).toEqual({ ok: false, kind: "invalid-code" });
      expect(authenticate).not.toHaveBeenCalled();
    });

    it("accepts the padded form the browser page shows", async () => {
      const padded = Buffer.from(JSON.stringify({ identifier: "a", state: "bb" })).toString(
        "base64",
      );
      const { signIn, authenticate } = make();
      expect(await signIn.exchange(padded.replaceAll("+", "-").replaceAll("/", "_"))).toMatchObject(
        {
          ok: true,
        },
      );
      expect(authenticate).toHaveBeenCalledTimes(1);
    });
  });

  describe("error mapping", () => {
    it("the plugin has no verifier for the state: not started by this app run", async () => {
      const { signIn } = make({ throws: new Error("Code verifier not found.") });
      expect(await signIn.exchange(CODE)).toEqual({ ok: false, kind: "not-started-here" });
    });

    it("a network failure (TypeError): offline", async () => {
      const { signIn } = make({ throws: new TypeError("fetch failed") });
      expect(await signIn.exchange(CODE)).toEqual({ ok: false, kind: "offline" });
    });

    it.each([400, 404, 422])("a %s from the server: an invalid or expired code", async (status) => {
      const { signIn } = make({ result: { data: null, error: { status } } });
      expect(await signIn.exchange(CODE)).toEqual({ ok: false, kind: "invalid-code" });
    });

    it.each([500, 503, undefined])("a %s from the server: unknown", async (status) => {
      const { signIn } = make({ result: { data: null, error: { status } } });
      expect(await signIn.exchange(CODE)).toEqual({ ok: false, kind: "unknown" });
    });

    it("anything else thrown: unknown", async () => {
      const { signIn } = make({ throws: new Error("boom") });
      expect(await signIn.exchange(CODE)).toEqual({ ok: false, kind: "unknown" });
    });
  });
});

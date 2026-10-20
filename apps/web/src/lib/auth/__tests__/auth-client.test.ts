import { afterEach, describe, expect, it, vi } from "vitest";
import { authClient } from "../auth-client";
import { DESKTOP_COOKIE_NAME, decodeDesktopCode } from "../desktop-auth";
import { cookieValue } from "./desktop-cookie";

// The REAL client with the real `electronProxyClient` plugin (nothing mocked except the network),
// so a plugin rename or a changed cookie name fails here and not in the browser.

const state = "Ab3dEf6hIj9lMn2p";
const identifier = "aB3dEf6hIj9lMn2pQr5tUv8xYz0AbCdE";

afterEach(() => {
  vi.unstubAllGlobals();
  document.cookie = `${DESKTOP_COOKIE_NAME}=; expires=Thu, 01 Jan 1970 00:00:00 UTC; path=/`;
});

describe("the web auth client's Electron proxy plugin", () => {
  it("exposes the actions /auth/desktop calls", () => {
    expect(typeof authClient.electron.getAuthorizationCode).toBe("function");
    expect(typeof authClient.electron.transferUser).toBe("function");
    expect(typeof authClient.ensureElectronRedirect).toBe("function");
  });

  it("reads the code from the better-auth.yui-desktop cookie the server sets", () => {
    expect(authClient.electron.getAuthorizationCode()).toBeNull();
    const code = cookieValue(identifier, state);
    document.cookie = `better-auth.yui-desktop=${encodeURIComponent(code)}; path=/`;
    const read = authClient.electron.getAuthorizationCode();
    expect(read).not.toBeNull();
    expect(decodeDesktopCode(read!)).toEqual({ identifier, state });
  });

  it("does not read the plugin's default cookie name: it is <cookiePrefix>.<clientID>", () => {
    document.cookie = `better-auth.electron=${cookieValue(identifier, state)}; path=/`;
    expect(authClient.electron.getAuthorizationCode()).toBeNull();
    document.cookie = "better-auth.electron=; expires=Thu, 01 Jan 1970 00:00:00 UTC; path=/";
  });

  it("opens yui://auth/callback#token=<cookie value> and then deletes the cookie", () => {
    vi.useFakeTimers();
    const replace = vi.fn();
    const original = window.location;
    Object.defineProperty(window, "location", {
      configurable: true,
      value: { ...original, replace },
    });
    try {
      const code = cookieValue(identifier, state);
      document.cookie = `${DESKTOP_COOKIE_NAME}=${code}; path=/`;
      authClient.ensureElectronRedirect();
      vi.advanceTimersByTime(150);
      expect(replace).toHaveBeenCalledWith(`yui://auth/callback#token=${code}`);
      // Deleted by the redirect helper, which is why the page keeps the value first.
      expect(authClient.electron.getAuthorizationCode()).toBeNull();
    } finally {
      Object.defineProperty(window, "location", { configurable: true, value: original });
      vi.useRealTimers();
    }
  });

  it("sends the transfer to the server with the app's query on the URL", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(
        new Response(
          JSON.stringify({ url: null, redirect: false, electron_authorization_code: identifier }),
          { status: 200, headers: { "content-type": "application/json" } },
        ),
      );
    // better-fetch binds the global `fetch` when the client is created, so stub first.
    vi.stubGlobal("fetch", fetchMock);
    vi.resetModules();
    const { authClient: client } = await import("../auth-client");
    const query = {
      client_id: "yui-desktop",
      state,
      code_challenge: "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM",
    };

    const { data } = await client.electron.transferUser({ fetchOptions: { query } });

    expect(data?.electron_authorization_code).toBe(identifier);
    const [input, init] = fetchMock.mock.calls[0]! as [string | URL | Request, RequestInit?];
    const url = new URL(input instanceof Request ? input.url : String(input), "http://localhost");
    const method = init?.method ?? (input instanceof Request ? input.method : undefined);
    expect(method).toBe("POST");
    expect(url.pathname).toBe("/api/auth/electron/transfer-user");
    expect(Object.fromEntries(url.searchParams)).toEqual(query);
  });
});

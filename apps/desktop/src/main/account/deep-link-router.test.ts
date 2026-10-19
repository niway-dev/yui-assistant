import { afterEach, describe, expect, it, vi } from "vitest";
import { createDeepLinkRouter, findDeepLink, parseAuthCallback } from "./deep-link-router";

const CODE = "eyJpZGVudGlmaWVyIjoiYWJjIiwic3RhdGUiOiJ4eXoifQ==";

describe("parseAuthCallback", () => {
  it.each([`yui:/auth/callback#token=${CODE}`, `yui://auth/callback#token=${CODE}`])(
    "returns the value of %s, untouched",
    (link) => {
      expect(parseAuthCallback(link)).toBe(CODE);
    },
  );

  it("ignores yui://billing/refresh, which is reserved", () => {
    expect(parseAuthCallback("yui://billing/refresh")).toBeNull();
    expect(parseAuthCallback("yui:/billing/refresh")).toBeNull();
    expect(parseAuthCallback("yui://billing/refresh#token=abc")).toBeNull();
  });

  it("ignores other paths, hosts and schemes", () => {
    expect(parseAuthCallback("yui://auth/other#token=abc")).toBeNull();
    expect(parseAuthCallback("yui://evil/callback#token=abc")).toBeNull();
    expect(parseAuthCallback("https://auth/callback#token=abc")).toBeNull();
    expect(parseAuthCallback("other:/auth/callback#token=abc")).toBeNull();
  });

  it("ignores a link with no token, an empty token, or the token in the query", () => {
    expect(parseAuthCallback("yui://auth/callback")).toBeNull();
    expect(parseAuthCallback("yui://auth/callback#token=")).toBeNull();
    expect(parseAuthCallback("yui://auth/callback?token=abc")).toBeNull();
  });

  it("ignores text that is not a URL", () => {
    expect(parseAuthCallback("")).toBeNull();
    expect(parseAuthCallback("--inspect")).toBeNull();
  });
});

describe("findDeepLink", () => {
  it("finds the link among a launch's arguments, past leading flags", () => {
    expect(
      findDeepLink([
        "C:\\Yui\\Yui.exe",
        "--allow-file-access",
        "--flag",
        `yui://auth/callback#token=${CODE}`,
      ]),
    ).toBe(`yui://auth/callback#token=${CODE}`);
  });

  it("returns null when none is there", () => {
    expect(findDeepLink(["/Applications/Yui", "--flag"])).toBeNull();
  });
});

describe("createDeepLinkRouter", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  function make() {
    const onSignInCode = vi.fn();
    const onIgnored = vi.fn();
    return { router: createDeepLinkRouter({ onSignInCode, onIgnored }), onSignInCode, onIgnored };
  }

  it("queues links that arrive before the app is ready, and dispatches them in order on start()", () => {
    const { router, onSignInCode, onIgnored } = make();
    router.receive(`yui://auth/callback#token=${CODE}`);
    router.receive("yui://billing/refresh");
    expect(onSignInCode).not.toHaveBeenCalled();

    router.start();
    expect(onSignInCode.mock.calls).toEqual([[CODE]]);
    expect(onIgnored).toHaveBeenCalledTimes(1);
  });

  it("dispatches later links straight away, and each queued link only once", () => {
    const { router, onSignInCode } = make();
    router.receive(`yui://auth/callback#token=early`);
    router.start();
    router.receive(`yui:/auth/callback#token=late`);
    router.start();
    expect(onSignInCode.mock.calls).toEqual([["early"], ["late"]]);
  });

  it("takes the link out of a cold start's arguments, and nothing from arguments without one", () => {
    const { router, onSignInCode } = make();
    router.receiveArgv(["/Applications/Yui", "--flag"]);
    router.receiveArgv(["/Applications/Yui", "--flag", `yui://auth/callback#token=${CODE}`]);
    router.start();
    expect(onSignInCode.mock.calls).toEqual([[CODE]]);
  });

  it("is inert for other paths and never hands a URL to its handlers", () => {
    const { router, onSignInCode, onIgnored } = make();
    router.start();
    router.receive("yui://billing/refresh");
    router.receive("yui://auth/callback");
    router.receive("https://example.com/auth/callback#token=abc");
    expect(onSignInCode).not.toHaveBeenCalled();
    expect(onIgnored).toHaveBeenCalledTimes(2);
    for (const call of onIgnored.mock.calls) expect(call).toEqual([]);
  });

  it("never logs, even when the link carries a code", () => {
    const spies = (["log", "info", "warn", "error", "debug"] as const).map((method) =>
      vi.spyOn(console, method).mockImplementation(() => {}),
    );
    const { router } = make();
    router.receive(`yui://auth/callback#token=${CODE}`);
    router.start();
    router.receive("yui://billing/refresh");
    for (const spy of spies) expect(spy).not.toHaveBeenCalled();
  });
});

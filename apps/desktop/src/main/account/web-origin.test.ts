import { describe, expect, it } from "vitest";
import { DEV_WEB_ORIGIN, resolveWebOrigin } from "./web-origin";

describe("resolveWebOrigin", () => {
  it("defaults to the local web app in development", () => {
    expect(resolveWebOrigin({ configured: undefined, isPackaged: false })).toBe(DEV_WEB_ORIGIN);
    expect(resolveWebOrigin({ configured: "", isPackaged: false })).toBe("http://localhost:3001");
    expect(resolveWebOrigin({ configured: "  ", isPackaged: false })).toBe("http://localhost:3001");
  });

  it("has no guess for a packaged build: it reports not configured", () => {
    expect(resolveWebOrigin({ configured: undefined, isPackaged: true })).toBeNull();
    expect(resolveWebOrigin({ configured: "", isPackaged: true })).toBeNull();
    expect(resolveWebOrigin({ configured: "  ", isPackaged: true })).toBeNull();
  });

  it("takes a configured URL as its origin, without a path or trailing slash", () => {
    expect(resolveWebOrigin({ configured: "https://askyui.app/", isPackaged: true })).toBe(
      "https://askyui.app",
    );
    expect(resolveWebOrigin({ configured: "http://localhost:4000/x?y=1", isPackaged: false })).toBe(
      "http://localhost:4000",
    );
  });

  it("treats anything that is not an http(s) URL as not configured", () => {
    expect(resolveWebOrigin({ configured: "not a url", isPackaged: true })).toBeNull();
    expect(resolveWebOrigin({ configured: "file:///etc/passwd", isPackaged: false })).toBe(
      DEV_WEB_ORIGIN,
    );
    expect(resolveWebOrigin({ configured: "yui://auth", isPackaged: true })).toBeNull();
  });
});

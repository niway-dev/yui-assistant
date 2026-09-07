import { describe, expect, it } from "vitest";
import { isPlatform, PLATFORMS, platformFromNodePlatform } from "./platform";

describe("isPlatform", () => {
  it("accepts exactly the three platforms and nothing else", () => {
    for (const platform of PLATFORMS) expect(isPlatform(platform)).toBe(true);
    expect(isPlatform("darwin")).toBe(false); // the Node name, deliberately not ours
    expect(isPlatform(null)).toBe(false);
  });
});

describe("platformFromNodePlatform", () => {
  it("maps Node's own names onto this app's", () => {
    expect(platformFromNodePlatform("darwin")).toBe("mac");
    expect(platformFromNodePlatform("win32")).toBe("windows");
    expect(platformFromNodePlatform("linux")).toBe("linux");
  });

  /**
   * The mapping is what stops Node's vocabulary reaching the renderer, so the
   * interesting case is the one nobody plans for: some other Unix. It has to
   * answer with a real `Platform`, never with the name it was handed.
   */
  it("treats every other desktop as Linux rather than passing the name through", () => {
    for (const other of ["freebsd", "openbsd", "sunos", "aix", ""]) {
      expect(platformFromNodePlatform(other)).toBe("linux");
      expect(isPlatform(platformFromNodePlatform(other))).toBe(true);
    }
  });
});

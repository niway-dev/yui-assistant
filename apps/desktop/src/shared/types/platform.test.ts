import { describe, expect, it } from "vitest";
import { isPlatform, PLATFORMS } from "./platform";

describe("isPlatform", () => {
  it("accepts exactly the three platforms and nothing else", () => {
    for (const platform of PLATFORMS) expect(isPlatform(platform)).toBe(true);
    expect(isPlatform("darwin")).toBe(false); // the Node name, deliberately not ours
    expect(isPlatform(null)).toBe(false);
  });
});

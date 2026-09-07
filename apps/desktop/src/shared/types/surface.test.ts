import { describe, expect, it } from "vitest";
import { resolveSurface } from "./surface";

describe("resolveSurface", () => {
  it("is session only for ?surface=session", () => {
    expect(resolveSurface("?surface=session")).toBe("session");
    expect(resolveSurface("?surface=main")).toBe("main");
    expect(resolveSurface("")).toBe("main");
    expect(resolveSurface("?surface=other")).toBe("main");
  });
});

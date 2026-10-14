import { describe, expect, it } from "vitest";
import { resolveSurface } from "./surface";

describe("resolveSurface", () => {
  it("resolves each surface from its own query string", () => {
    expect(resolveSurface("?surface=widget")).toBe("widget");
    expect(resolveSurface("?surface=panel")).toBe("panel");
    expect(resolveSurface("?surface=popover")).toBe("popover");
    expect(resolveSurface("?surface=main")).toBe("main");
  });

  it("falls back to the base app for anything unknown, so no window can render blank", () => {
    expect(resolveSurface("?surface=session")).toBe("main"); // the retired name
    expect(resolveSurface("")).toBe("main");
    expect(resolveSurface("?surface=")).toBe("main");
  });
});

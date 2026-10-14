import { describe, expect, it } from "vitest";
import { thumbSize } from "./thumb-size";

describe("thumbSize", () => {
  it("draws a 16:9 display wide and a 16:10 one a little narrower", () => {
    expect(thumbSize(1920, 1080)).toEqual({ width: 48, height: 27 });
    expect(thumbSize(1512, 982)).toEqual({ width: 43, height: 28 });
  });

  it("fits an ultrawide to the width and a portrait display to the height", () => {
    expect(thumbSize(3440, 1440)).toEqual({ width: 48, height: 20 });
    expect(thumbSize(1080, 1920)).toEqual({ width: 16, height: 28 });
  });

  it("falls back to a 16:9 box for a degenerate size", () => {
    expect(thumbSize(0, 0)).toEqual({ width: 48, height: 27 });
  });
});

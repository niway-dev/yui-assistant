import { describe, expect, it } from "vitest";
import { isReachable, rehomeBounds } from "./display-recovery";

const LAPTOP = { x: 0, y: 25, width: 1440, height: 875 };
const EXTERNAL = { x: 1440, y: 0, width: 2560, height: 1440 };

describe("isReachable", () => {
  it("calls a window on a connected display reachable", () => {
    expect(isReachable({ x: 1600, y: 100, width: 680, height: 760 }, [LAPTOP, EXTERNAL])).toBe(
      true,
    );
  });

  it("calls a window on a display that is gone unreachable", () => {
    expect(isReachable({ x: 1600, y: 100, width: 680, height: 760 }, [LAPTOP])).toBe(false);
  });

  it("calls a barely-peeking window unreachable, so a sliver is not treated as usable", () => {
    expect(isReachable({ x: 1430, y: 100, width: 680, height: 760 }, [LAPTOP], 80)).toBe(false);
  });
});

describe("rehomeBounds", () => {
  it("rehomes a stranded window centred on the fallback, keeping its size", () => {
    expect(rehomeBounds({ x: 1600, y: 100, width: 680, height: 760 }, LAPTOP)).toEqual({
      x: 380,
      y: 82,
      width: 680,
      height: 760,
    });
  });
});

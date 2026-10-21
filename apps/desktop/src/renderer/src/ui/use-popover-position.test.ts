import { describe, expect, it } from "vitest";
import { popoverPosition } from "./use-popover-position";

const VIEWPORT = { width: 1000, height: 700 };
const trigger = (
  overrides: Partial<{ top: number; bottom: number; left: number; width: number }>,
) => ({
  top: 100,
  bottom: 132,
  left: 200,
  width: 180,
  ...overrides,
});

describe("popoverPosition", () => {
  it("opens below the trigger when the list fits there", () => {
    const result = popoverPosition({
      trigger: trigger({}),
      contentHeight: 150,
      contentWidth: 100,
      viewport: VIEWPORT,
    });

    expect(result).toMatchObject({ placement: "below", top: 136, left: 200, width: 180 });
    expect(result.maxHeight).toBe(320);
  });

  it("flips above when below is too short and above has room", () => {
    const result = popoverPosition({
      trigger: trigger({ top: 600, bottom: 632 }),
      contentHeight: 200,
      contentWidth: 100,
      viewport: VIEWPORT,
    });

    // 700 - 600 + 4: the list's bottom edge sits 4px over the trigger's top.
    expect(result).toMatchObject({ placement: "above", bottom: 104 });
    expect(result.top).toBeUndefined();
  });

  it("caps maxHeight to the roomier side when neither side fits the list", () => {
    const short = { width: 1000, height: 300 };
    const result = popoverPosition({
      trigger: trigger({ top: 200, bottom: 232 }),
      contentHeight: 400,
      contentWidth: 100,
      viewport: short,
    });

    // below = 300 - 232 - 4 - 8 = 56; above = 200 - 4 - 8 = 188.
    expect(result.placement).toBe("above");
    expect(result.maxHeight).toBe(188);
  });

  it("scrolls below when below is the roomier side", () => {
    const result = popoverPosition({
      trigger: trigger({ top: 20, bottom: 52 }),
      contentHeight: 900,
      contentWidth: 100,
      viewport: { width: 1000, height: 400 },
    });

    expect(result.placement).toBe("below");
    expect(result.maxHeight).toBe(320);
  });

  it("limits the list to the cap even when more room is free", () => {
    const result = popoverPosition({
      trigger: trigger({}),
      contentHeight: 900,
      contentWidth: 100,
      viewport: VIEWPORT,
    });

    expect(result.maxHeight).toBe(320);
  });

  it("nudges the list left when it would cross the right edge", () => {
    const result = popoverPosition({
      trigger: trigger({ left: 900, width: 80 }),
      contentHeight: 100,
      contentWidth: 240,
      viewport: VIEWPORT,
    });

    expect(result.width).toBe(240);
    expect(result.left).toBe(1000 - 240 - 8);
  });

  it("never makes the list narrower than the trigger", () => {
    const result = popoverPosition({
      trigger: trigger({ width: 260 }),
      contentHeight: 100,
      contentWidth: 90,
      viewport: VIEWPORT,
    });

    expect(result.width).toBe(260);
  });

  it("keeps a list wider than the window inside the margins", () => {
    const result = popoverPosition({
      trigger: trigger({ left: 4 }),
      contentHeight: 100,
      contentWidth: 2000,
      viewport: VIEWPORT,
    });

    expect(result.width).toBe(984);
    expect(result.left).toBe(8);
  });
});

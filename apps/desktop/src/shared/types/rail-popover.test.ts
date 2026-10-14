import { describe, expect, it } from "vitest";
import {
  isRailPopoverAnchor,
  isRailPopoverCloseReason,
  isRailPopoverContent,
  isRailPopoverMenu,
  isRailPopoverSelection,
} from "./rail-popover";

const mic = {
  menu: "mic",
  devices: [{ id: "a", label: "USB Microphone" }],
  selectedId: "a",
  unavailable: null,
  level: 0.5,
  live: true,
  soundSettings: true,
};

describe("rail popover guards", () => {
  it("accepts a well-formed anchor and rejects anything with a missing or non-finite side", () => {
    expect(isRailPopoverAnchor({ x: 12, y: 300, width: 256, height: 48 })).toBe(true);
    expect(isRailPopoverAnchor({ x: 12, y: 300, width: 256 })).toBe(false);
    expect(isRailPopoverAnchor({ x: 12, y: Number.NaN, width: 256, height: 48 })).toBe(false);
    expect(isRailPopoverAnchor(null)).toBe(false);
  });

  it("accepts the two menus' content", () => {
    expect(isRailPopoverContent(mic)).toBe(true);
    expect(isRailPopoverContent({ ...mic, unavailable: { id: "gone" } })).toBe(true);
    expect(isRailPopoverContent({ menu: "display", selectedId: null })).toBe(true);
    expect(isRailPopoverContent({ menu: "display", selectedId: "7" })).toBe(true);
  });

  it("rejects content that would reach the popover malformed", () => {
    expect(isRailPopoverContent({ ...mic, devices: [{ id: 1, label: "x" }] })).toBe(false);
    expect(isRailPopoverContent({ ...mic, level: Number.POSITIVE_INFINITY })).toBe(false);
    expect(isRailPopoverContent({ ...mic, live: "yes" })).toBe(false);
    expect(isRailPopoverContent({ menu: "display", selectedId: 7 })).toBe(false);
    expect(isRailPopoverContent({ menu: "other" })).toBe(false);
  });

  it("knows the menus, the close reasons and a selection", () => {
    expect(isRailPopoverMenu("mic")).toBe(true);
    expect(isRailPopoverMenu("settings")).toBe(false);
    expect(isRailPopoverCloseReason("escape")).toBe(true);
    expect(isRailPopoverCloseReason("rail-moved")).toBe(true);
    expect(isRailPopoverCloseReason("nope")).toBe(false);
    expect(isRailPopoverSelection({ menu: "mic", id: "a" })).toBe(true);
    expect(isRailPopoverSelection({ menu: "mic", id: "" })).toBe(false);
    expect(isRailPopoverSelection({ menu: "x", id: "a" })).toBe(false);
  });
});

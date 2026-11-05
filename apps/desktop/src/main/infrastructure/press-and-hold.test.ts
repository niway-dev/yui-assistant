import { describe, expect, it, vi } from "vitest";
import {
  PRESS_AND_HOLD_KEY,
  registerPressAndHoldOff,
  shouldDisablePressAndHold,
} from "./press-and-hold";

describe("shouldDisablePressAndHold", () => {
  it("applies on macOS only", () => {
    expect(shouldDisablePressAndHold("darwin")).toBe(true);
    expect(shouldDisablePressAndHold("win32")).toBe(false);
    expect(shouldDisablePressAndHold("linux")).toBe(false);
  });
});

describe("registerPressAndHoldOff", () => {
  it("writes ApplePressAndHoldEnabled = false on macOS", () => {
    const prefs = { setUserDefault: vi.fn() };
    registerPressAndHoldOff("darwin", prefs);
    expect(prefs.setUserDefault).toHaveBeenCalledExactlyOnceWith(
      PRESS_AND_HOLD_KEY,
      "boolean",
      false,
    );
    expect(PRESS_AND_HOLD_KEY).toBe("ApplePressAndHoldEnabled");
  });

  it("does nothing on Windows and Linux", () => {
    const prefs = { setUserDefault: vi.fn() };
    registerPressAndHoldOff("win32", prefs);
    registerPressAndHoldOff("linux", prefs);
    expect(prefs.setUserDefault).not.toHaveBeenCalled();
  });
});

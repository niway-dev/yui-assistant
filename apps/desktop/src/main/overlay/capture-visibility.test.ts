import { describe, expect, it } from "vitest";
import { CaptureVisibilityState, resolveContentProtection } from "./capture-visibility";

describe("CaptureVisibilityState", () => {
  it("starts protected (false) on every construction — never persisted, never inherited", () => {
    expect(new CaptureVisibilityState().get()).toBe(false);
  });

  it("reflects the last value set", () => {
    const state = new CaptureVisibilityState();
    expect(state.set(true)).toBe(true);
    expect(state.get()).toBe(true);
    expect(state.set(false)).toBe(false);
    expect(state.get()).toBe(false);
  });

  it("a fresh instance never sees a previous instance's state", () => {
    const first = new CaptureVisibilityState();
    first.set(true);
    expect(new CaptureVisibilityState().get()).toBe(false);
  });
});

describe("resolveContentProtection", () => {
  it("protects when the build allows it and the debug override is off", () => {
    expect(
      resolveContentProtection({ baseProtectionEnabled: true, debugCaptureVisible: false }),
    ).toBe(true);
  });

  it("does not protect when the debug override is on, even though the build allows it", () => {
    expect(
      resolveContentProtection({ baseProtectionEnabled: true, debugCaptureVisible: true }),
    ).toBe(false);
  });

  it("never protects when the build itself cannot (the dev control build), regardless of the toggle", () => {
    expect(
      resolveContentProtection({ baseProtectionEnabled: false, debugCaptureVisible: false }),
    ).toBe(false);
    expect(
      resolveContentProtection({ baseProtectionEnabled: false, debugCaptureVisible: true }),
    ).toBe(false);
  });
});

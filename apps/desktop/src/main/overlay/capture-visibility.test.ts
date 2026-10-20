import { describe, expect, it } from "vitest";
import {
  CaptureVisibilityState,
  canHideFromCapture,
  platformSupportsContentProtection,
  resolveCaptureVisibilityStatus,
  resolveContentProtection,
} from "./capture-visibility";

describe("CaptureVisibilityState", () => {
  it("starts hidden (false) on every construction — never persisted, never inherited", () => {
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
  it("protects when the build allows it and visibility is not requested", () => {
    expect(
      resolveContentProtection({ baseProtectionEnabled: true, captureVisibleRequested: false }),
    ).toBe(true);
  });

  it("does not protect when visibility is requested, even though the build allows it", () => {
    expect(
      resolveContentProtection({ baseProtectionEnabled: true, captureVisibleRequested: true }),
    ).toBe(false);
  });

  it("never protects when the build itself cannot (the dev control build), regardless of the toggle", () => {
    expect(
      resolveContentProtection({ baseProtectionEnabled: false, captureVisibleRequested: false }),
    ).toBe(false);
    expect(
      resolveContentProtection({ baseProtectionEnabled: false, captureVisibleRequested: true }),
    ).toBe(false);
  });
});

describe("platformSupportsContentProtection", () => {
  it("is true only where Electron documents setContentProtection: macOS and Windows", () => {
    expect(platformSupportsContentProtection("darwin")).toBe(true);
    expect(platformSupportsContentProtection("win32")).toBe(true);
    expect(platformSupportsContentProtection("linux")).toBe(false);
    expect(platformSupportsContentProtection("freebsd")).toBe(false);
  });
});

describe("canHideFromCapture", () => {
  it("needs both a build that protects and a platform that supports it", () => {
    expect(canHideFromCapture({ buildCanProtect: true, platform: "darwin" })).toBe(true);
    expect(canHideFromCapture({ buildCanProtect: true, platform: "win32" })).toBe(true);
    expect(canHideFromCapture({ buildCanProtect: false, platform: "darwin" })).toBe(false);
    expect(canHideFromCapture({ buildCanProtect: true, platform: "linux" })).toBe(false);
  });
});

describe("resolveCaptureVisibilityStatus", () => {
  const protectedWindow = { contentProtectionEnabled: true };
  const exposedWindow = { contentProtectionEnabled: false };

  it("says hidden only when the app can hide and every window is protected", () => {
    expect(
      resolveCaptureVisibilityStatus({
        canHide: true,
        windows: [protectedWindow, protectedWindow, protectedWindow],
      }),
    ).toEqual({ visible: false, canHide: true });
  });

  it("says visible when every window has protection lifted", () => {
    expect(
      resolveCaptureVisibilityStatus({ canHide: true, windows: [exposedWindow, exposedWindow] }),
    ).toEqual({ visible: true, canHide: true });
  });

  it("says visible when even one window is left unprotected — never a half-truth", () => {
    expect(
      resolveCaptureVisibilityStatus({ canHide: true, windows: [protectedWindow, exposedWindow] }),
    ).toEqual({ visible: true, canHide: true });
  });

  it("says visible when the build or platform cannot hide, whatever the windows report", () => {
    expect(resolveCaptureVisibilityStatus({ canHide: false, windows: [protectedWindow] })).toEqual({
      visible: true,
      canHide: false,
    });
  });
});

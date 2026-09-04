import type { PermissionState } from "@shared/types";
import { describe, expect, it } from "vitest";
import { computeCaptureChannelState } from "./capture-state";

const BASE = {
  supported: true,
  permission: "granted" as PermissionState,
  requested: true,
  acquired: true,
};

describe("computeCaptureChannelState", () => {
  it("is active only when supported, not denied, requested, and actually acquired", () => {
    expect(computeCaptureChannelState(BASE)).toBe("active");
  });

  it("is unavailable when the platform has no implementation, regardless of everything else", () => {
    expect(computeCaptureChannelState({ ...BASE, supported: false })).toBe("unavailable");
    expect(
      computeCaptureChannelState({
        ...BASE,
        supported: false,
        permission: "granted",
        acquired: true,
      }),
    ).toBe("unavailable");
  });

  it("is denied when the OS permission was refused, even if a stream was somehow acquired", () => {
    expect(computeCaptureChannelState({ ...BASE, permission: "denied", acquired: true })).toBe(
      "denied",
    );
  });

  it("is available (not active) when requested but not yet acquired", () => {
    expect(computeCaptureChannelState({ ...BASE, requested: true, acquired: false })).toBe(
      "available",
    );
  });

  it("is available (not active) when acquired somehow but not actually requested by the audio-mode preference", () => {
    expect(computeCaptureChannelState({ ...BASE, requested: false, acquired: true })).toBe(
      "available",
    );
  });

  it("is available when permission is not-determined and nothing has been requested yet", () => {
    expect(
      computeCaptureChannelState({
        supported: true,
        permission: "not-determined",
        requested: false,
        acquired: false,
      }),
    ).toBe("available");
  });

  it("never reports active for a channel excluded by the audio-mode preference — distinct from a captured-but-silent channel", () => {
    // "Off" (not requested) and "active but silent" must never collapse to
    // the same CaptureChannelState — the meter relies on this to render the
    // two differently.
    const off = computeCaptureChannelState({ ...BASE, requested: false, acquired: false });
    const activeButSilent = computeCaptureChannelState({
      ...BASE,
      requested: true,
      acquired: true,
    });
    expect(off).not.toBe(activeButSilent);
  });

  it("unavailable takes priority over denied", () => {
    expect(computeCaptureChannelState({ ...BASE, supported: false, permission: "denied" })).toBe(
      "unavailable",
    );
  });
});

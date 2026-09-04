import { describe, expect, it } from "vitest";
import {
  mergeDisableFeaturesSwitch,
  resolveDisabledChromiumFeatures,
  resolveSystemAudioStrategy,
} from "./system-audio-strategy";

describe("resolveSystemAudioStrategy", () => {
  it("macOS: the legacy desktopCapturer + chromeMediaSource path (ScreenCaptureKit audio, under the Screen Recording permission)", () => {
    expect(resolveSystemAudioStrategy("darwin")).toBe("desktop-capturer-legacy");
  });

  it("Windows: setDisplayMediaRequestHandler's audio:'loopback', per Electron's own docs", () => {
    expect(resolveSystemAudioStrategy("win32")).toBe("display-media-loopback");
  });

  it.each(["linux", "freebsd", "aix", "sunos"] as NodeJS.Platform[])(
    "%s: honestly unavailable — no Electron-documented path at this pin",
    (platform) => {
      expect(resolveSystemAudioStrategy(platform)).toBe("unavailable");
    },
  );
});

describe("resolveDisabledChromiumFeatures", () => {
  it("macOS: opts out of the CoreAudio Tap loopback so system audio stays under the Screen Recording permission (ADR-0011)", () => {
    expect(resolveDisabledChromiumFeatures("darwin")).toEqual([
      "MacCatapLoopbackAudioForScreenShare",
    ]);
  });

  it.each(["win32", "linux"] as NodeJS.Platform[])("%s: nothing to disable", (platform) => {
    expect(resolveDisabledChromiumFeatures(platform)).toEqual([]);
  });
});

describe("mergeDisableFeaturesSwitch", () => {
  it("returns the features alone when nothing was set before", () => {
    expect(mergeDisableFeaturesSwitch("", ["A"])).toBe("A");
    expect(mergeDisableFeaturesSwitch(undefined, ["A", "B"])).toBe("A,B");
  });

  it("never clobbers an already-present --disable-features value — appends to it", () => {
    expect(mergeDisableFeaturesSwitch("X,Y", ["A"])).toBe("X,Y,A");
  });

  it("does not duplicate a feature already present", () => {
    expect(mergeDisableFeaturesSwitch("A,X", ["A"])).toBe("A,X");
  });

  it("is null when there is nothing to disable, so no switch gets appended at all", () => {
    expect(mergeDisableFeaturesSwitch("", [])).toBeNull();
    expect(mergeDisableFeaturesSwitch("X", [])).toBeNull();
  });
});

import { describe, expect, it } from "vitest";
import { resolveSystemAudioStrategy } from "./system-audio-strategy";

describe("resolveSystemAudioStrategy", () => {
  it("macOS: the legacy desktopCapturer + chromeMediaSource path (CoreAudio Tap, default since Electron v39)", () => {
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

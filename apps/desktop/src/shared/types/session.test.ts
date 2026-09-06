import { describe, expect, it } from "vitest";
import { isSessionSettings } from "./session";
import { isSessionWindowLayout } from "./session-window";

describe("isSessionSettings", () => {
  it("accepts a complete settings object and rejects a wrong mode", () => {
    expect(
      isSessionSettings({
        audioMode: "both",
        captureDisplayId: null,
        transcriptionMode: "local-whisper",
        reasoningMode: "gemini",
      }),
    ).toBe(true);
    expect(
      isSessionSettings({
        audioMode: "stereo",
        captureDisplayId: null,
        transcriptionMode: "local-whisper",
        reasoningMode: "gemini",
      }),
    ).toBe(false);
    expect(isSessionSettings(null)).toBe(false);
  });
});

describe("isSessionWindowLayout", () => {
  it("accepts the two widget states with a boolean panel", () => {
    expect(isSessionWindowLayout({ widget: "collapsed", panel: true })).toBe(true);
    expect(isSessionWindowLayout({ widget: "wide", panel: true })).toBe(false);
    expect(isSessionWindowLayout({ widget: "expanded" })).toBe(false);
  });
});

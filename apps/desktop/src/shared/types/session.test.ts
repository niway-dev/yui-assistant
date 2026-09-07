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
  it("accepts the two widget states and nothing else", () => {
    expect(isSessionWindowLayout({ widget: "collapsed" })).toBe(true);
    expect(isSessionWindowLayout({ widget: "expanded" })).toBe(true);
    expect(isSessionWindowLayout({ widget: "wide" })).toBe(false);
    expect(isSessionWindowLayout({})).toBe(false);
    expect(isSessionWindowLayout(null)).toBe(false);
  });

  /** The panel is its own window now — a widget window reporting one is a stale sender, and its widget state is still the only thing main sizes from. */
  it("ignores a panel field a stale renderer still sends", () => {
    expect(isSessionWindowLayout({ widget: "collapsed", panel: true })).toBe(true);
  });
});

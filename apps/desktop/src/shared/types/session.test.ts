import { describe, expect, it } from "vitest";
import { isSessionSettings } from "./session";
import { isSessionWindowLayout } from "./session-window";

describe("isSessionSettings", () => {
  it("accepts a complete settings object and rejects a wrong mode", () => {
    expect(
      isSessionSettings({
        audioMode: "both",
        captureDisplayId: null,
        transcriptionMode: "local-parakeet",
        reasoningMode: "gemini",
      }),
    ).toBe(true);
    expect(
      isSessionSettings({
        audioMode: "stereo",
        captureDisplayId: null,
        transcriptionMode: "local-parakeet",
        reasoningMode: "gemini",
      }),
    ).toBe(false);
    expect(isSessionSettings(null)).toBe(false);
  });

  // Backwards compatibility: a session stored before `localReasoningModelId`
  // existed has no such field, and `isSessionSettings` must keep accepting
  // it — catalog validation for a *present* id belongs at the IPC boundary
  // (`session.ipc.ts`), not in this type guard.
  it("accepts a settings object with no localReasoningModelId (pre-existing stored sessions)", () => {
    expect(
      isSessionSettings({
        audioMode: "both",
        captureDisplayId: null,
        transcriptionMode: "local-parakeet",
        reasoningMode: "local-llama",
      }),
    ).toBe(true);
  });

  // This type guard only checks shape (is it a string?), not whether the id
  // resolves in the catalog — that check is the IPC boundary's job, so an
  // unknown id still passes here.
  it("accepts any string localReasoningModelId by shape; catalog validity is checked elsewhere", () => {
    expect(
      isSessionSettings({
        audioMode: "both",
        captureDisplayId: null,
        transcriptionMode: "local-parakeet",
        reasoningMode: "local-llama",
        localReasoningModelId: "not-a-real-catalog-id",
      }),
    ).toBe(true);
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

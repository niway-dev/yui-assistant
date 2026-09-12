import { describe, expect, it } from "vitest";
import { effectiveAction, resolveSourcePolicy } from "./source-policy";

describe("resolveSourcePolicy", () => {
  it("general typed ask attaches nothing and never waits", () => {
    expect(resolveSourcePolicy("ask", "general")).toEqual({
      profileInstructions: false,
      profileMaterial: false,
      transcript: "none",
      image: "optional",
      waitForCutoff: false,
    });
  });
  it("context typed ask attaches everything and waits", () => {
    expect(resolveSourcePolicy("ask", "context")).toEqual({
      profileInstructions: true,
      profileMaterial: true,
      transcript: "bounded",
      image: "optional",
      waitForCutoff: true,
    });
  });
  it("assist-me forbids an image and waits on the cutoff", () => {
    expect(resolveSourcePolicy("assist-me", "general")).toEqual({
      profileInstructions: true,
      profileMaterial: true,
      transcript: "bounded",
      image: "forbidden",
      waitForCutoff: true,
    });
  });
  it("analyze-screen requires an image and attaches no material or transcript", () => {
    expect(resolveSourcePolicy("analyze-screen", "context")).toEqual({
      profileInstructions: true,
      profileMaterial: false,
      transcript: "none",
      image: "required",
      waitForCutoff: false,
    });
  });
  it("explain reads its parent's snapshot: no material, no transcript, no wait", () => {
    expect(resolveSourcePolicy("explain", "context")).toEqual({
      profileInstructions: false,
      profileMaterial: false,
      transcript: "none",
      image: "forbidden",
      waitForCutoff: false,
    });
  });
});

describe("effectiveAction", () => {
  it("treats a legacy null question with no action as assist-me", () => {
    expect(effectiveAction({ question: null })).toBe("assist-me");
  });
  it("defaults a typed legacy request to ask", () => {
    expect(effectiveAction({ question: "hi" })).toBe("ask");
  });
  it("passes an explicit action through", () => {
    expect(effectiveAction({ action: "analyze-screen", question: null })).toBe("analyze-screen");
  });
});

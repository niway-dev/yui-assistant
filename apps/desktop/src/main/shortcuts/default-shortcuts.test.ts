import { SHORTCUT_ACTIONS } from "@shared/types";
import { describe, expect, it } from "vitest";
import { resolveDefaultShortcuts } from "./default-shortcuts";

describe("resolveDefaultShortcuts", () => {
  it("uses the Alt-based move accelerators and CommandOrControl toggles on macOS", () => {
    expect(resolveDefaultShortcuts("darwin")).toEqual({
      moveOverlayUp: "Alt+Up",
      moveOverlayDown: "Alt+Down",
      moveOverlayLeft: "Alt+Left",
      moveOverlayRight: "Alt+Right",
      toggleVisibility: "CommandOrControl+\\",
      toggleClickThrough: "CommandOrControl+M",
      captureScreenshot: "CommandOrControl+Return",
      previousAnswer: "CommandOrControl+[",
      nextAnswer: "CommandOrControl+]",
      scrollThreadUp: "CommandOrControl+Shift+Up",
      scrollThreadDown: "CommandOrControl+Shift+Down",
      togglePanel: "CommandOrControl+Shift+\\",
      showBaseApp: "CommandOrControl+Shift+H",
    });
  });

  it("uses the Control-based move accelerators on Windows", () => {
    expect(resolveDefaultShortcuts("win32")).toEqual({
      moveOverlayUp: "Control+Up",
      moveOverlayDown: "Control+Down",
      moveOverlayLeft: "Control+Left",
      moveOverlayRight: "Control+Right",
      toggleVisibility: "CommandOrControl+\\",
      toggleClickThrough: "CommandOrControl+M",
      captureScreenshot: "CommandOrControl+Return",
      previousAnswer: "CommandOrControl+[",
      nextAnswer: "CommandOrControl+]",
      scrollThreadUp: "CommandOrControl+Shift+Up",
      scrollThreadDown: "CommandOrControl+Shift+Down",
      togglePanel: "CommandOrControl+Shift+\\",
      showBaseApp: "CommandOrControl+Shift+H",
    });
  });

  it("uses the same Control-based move accelerators on Linux as on Windows", () => {
    expect(resolveDefaultShortcuts("linux")).toEqual(resolveDefaultShortcuts("win32"));
  });

  it("resolves every action in SHORTCUT_ACTIONS, no more and no fewer", () => {
    expect(Object.keys(resolveDefaultShortcuts("darwin")).sort()).toEqual(
      [...SHORTCUT_ACTIONS].sort(),
    );
  });
});

import { SHORTCUT_ACTIONS } from "@shared/types";
import { describe, expect, it } from "vitest";
import { resolveDefaultShortcuts } from "./default-shortcuts";

describe("resolveDefaultShortcuts", () => {
  it("uses the Command+Option move accelerators and CommandOrControl toggles on macOS", () => {
    expect(resolveDefaultShortcuts("darwin")).toEqual({
      moveWidgetUp: "Command+Alt+Up",
      moveWidgetDown: "Command+Alt+Down",
      moveWidgetLeft: "Command+Alt+Left",
      moveWidgetRight: "Command+Alt+Right",
      toggleClickThrough: "CommandOrControl+M",
      captureScreenshot: "CommandOrControl+Return",
      previousAnswer: "CommandOrControl+[",
      nextAnswer: "CommandOrControl+]",
      scrollThreadUp: "CommandOrControl+Shift+Up",
      scrollThreadDown: "CommandOrControl+Shift+Down",
      togglePanel: "CommandOrControl+\\",
      showBaseApp: "CommandOrControl+Shift+H",
      gatherWindows: "Alt+Shift+G",
      askAboutTheCall: "CommandOrControl+Shift+A",
    });
  });

  it("uses the Control-based move accelerators on Windows", () => {
    expect(resolveDefaultShortcuts("win32")).toEqual({
      moveWidgetUp: "Control+Up",
      moveWidgetDown: "Control+Down",
      moveWidgetLeft: "Control+Left",
      moveWidgetRight: "Control+Right",
      toggleClickThrough: "CommandOrControl+M",
      captureScreenshot: "CommandOrControl+Return",
      previousAnswer: "CommandOrControl+[",
      nextAnswer: "CommandOrControl+]",
      scrollThreadUp: "CommandOrControl+Shift+Up",
      scrollThreadDown: "CommandOrControl+Shift+Down",
      togglePanel: "CommandOrControl+\\",
      showBaseApp: "CommandOrControl+Shift+H",
      gatherWindows: "Control+Shift+G",
      askAboutTheCall: "CommandOrControl+Shift+A",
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

import { SHORTCUT_ACTIONS } from "@shared/types";
import { describe, expect, it } from "vitest";
import { resolveDefaultShortcuts } from "./default-shortcuts";

describe("resolveDefaultShortcuts", () => {
  it("binds the three kept shortcuts on macOS", () => {
    expect(resolveDefaultShortcuts("darwin")).toEqual({
      togglePanel: "CommandOrControl+\\",
      askAboutTheCall: "CommandOrControl+Return",
      captureScreenshot: "CommandOrControl+Shift+Return",
    });
  });

  it("binds the same three shortcuts on Windows and Linux", () => {
    expect(resolveDefaultShortcuts("win32")).toEqual(resolveDefaultShortcuts("darwin"));
    expect(resolveDefaultShortcuts("linux")).toEqual(resolveDefaultShortcuts("darwin"));
  });

  it("resolves every action in SHORTCUT_ACTIONS, no more and no fewer", () => {
    expect(Object.keys(resolveDefaultShortcuts("darwin")).sort()).toEqual(
      [...SHORTCUT_ACTIONS].sort(),
    );
  });
});

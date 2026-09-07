import { describe, expect, it } from "vitest";
import { SHORTCUT_ACTIONS, SHORTCUT_DEFINITIONS } from "./shortcuts";

describe("SHORTCUT_ACTIONS", () => {
  it("includes togglePanel and showBaseApp", () => {
    expect(SHORTCUT_ACTIONS).toContain("togglePanel");
    expect(SHORTCUT_ACTIONS).toContain("showBaseApp");
  });
});

describe("SHORTCUT_DEFINITIONS", () => {
  it("defines togglePanel with the panel accelerator on both platforms", () => {
    const definition = SHORTCUT_DEFINITIONS.find((d) => d.action === "togglePanel");
    expect(definition).toEqual({
      action: "togglePanel",
      macAccelerator: "CommandOrControl+\\",
      otherAccelerator: "CommandOrControl+\\",
      label: "shortcuts.togglePanel.label",
      description: "shortcuts.togglePanel.description",
    });
  });

  it("defines showBaseApp with the same accelerator on both platforms", () => {
    const definition = SHORTCUT_DEFINITIONS.find((d) => d.action === "showBaseApp");
    expect(definition).toEqual({
      action: "showBaseApp",
      macAccelerator: "CommandOrControl+Shift+H",
      otherAccelerator: "CommandOrControl+Shift+H",
      label: "shortcuts.showBaseApp.label",
      description: "shortcuts.showBaseApp.description",
    });
  });

  it("has exactly one definition per action in SHORTCUT_ACTIONS, no more and no fewer", () => {
    expect(SHORTCUT_DEFINITIONS.map((d) => d.action).sort()).toEqual([...SHORTCUT_ACTIONS].sort());
  });
});

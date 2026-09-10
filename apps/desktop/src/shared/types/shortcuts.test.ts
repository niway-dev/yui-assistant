import { describe, expect, it } from "vitest";
import { SHORTCUT_ACTIONS, SHORTCUT_DEFINITIONS } from "./shortcuts";

describe("SHORTCUT_ACTIONS", () => {
  it("includes togglePanel, showBaseApp, gatherWindows and askAboutTheCall", () => {
    expect(SHORTCUT_ACTIONS).toContain("togglePanel");
    expect(SHORTCUT_ACTIONS).toContain("showBaseApp");
    expect(SHORTCUT_ACTIONS).toContain("gatherWindows");
    expect(SHORTCUT_ACTIONS).toContain("askAboutTheCall");
  });

  it("contains exactly the fourteen current actions", () => {
    expect([...SHORTCUT_ACTIONS].sort()).toEqual(
      [
        "askAboutTheCall",
        "captureScreenshot",
        "gatherWindows",
        "moveWidgetDown",
        "moveWidgetLeft",
        "moveWidgetRight",
        "moveWidgetUp",
        "nextAnswer",
        "previousAnswer",
        "scrollThreadDown",
        "scrollThreadUp",
        "showBaseApp",
        "toggleClickThrough",
        "togglePanel",
      ].sort(),
    );
  });

  it("no longer contains toggleVisibility — retired, not repointed", () => {
    expect(SHORTCUT_ACTIONS).not.toContain("toggleVisibility");
  });

  it("no longer contains any moveOverlay* action — renamed to moveWidget*", () => {
    for (const action of SHORTCUT_ACTIONS) {
      expect(action.startsWith("moveOverlay")).toBe(false);
    }
  });
});

describe("SHORTCUT_DEFINITIONS", () => {
  it("defines togglePanel with the short accelerator toggleVisibility used to hold", () => {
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

  it("defines gatherWindows with a per-platform accelerator and its label/description keys", () => {
    const definition = SHORTCUT_DEFINITIONS.find((d) => d.action === "gatherWindows");
    expect(definition).toEqual({
      action: "gatherWindows",
      macAccelerator: "Alt+Shift+G",
      otherAccelerator: "Control+Shift+G",
      label: "shortcuts.gatherWindows.label",
      description: "shortcuts.gatherWindows.description",
    });
  });

  it("defines askAboutTheCall with the same accelerator on both platforms and its label/description keys", () => {
    const definition = SHORTCUT_DEFINITIONS.find((d) => d.action === "askAboutTheCall");
    expect(definition).toEqual({
      action: "askAboutTheCall",
      macAccelerator: "CommandOrControl+Shift+A",
      otherAccelerator: "CommandOrControl+Shift+A",
      label: "shortcuts.askAboutTheCall.label",
      description: "shortcuts.askAboutTheCall.description",
    });
  });

  it("has exactly one definition per action in SHORTCUT_ACTIONS, no more and no fewer", () => {
    expect(SHORTCUT_DEFINITIONS.map((d) => d.action).sort()).toEqual([...SHORTCUT_ACTIONS].sort());
  });

  /**
   * `globalShortcut.register` binds one accelerator to one callback: give two
   * actions the same default and the first to register wins while the second
   * fails silently, so an action ships dead and the editor still shows it
   * bound. `togglePanel` shipped exactly that way against `toggleVisibility`.
   * Checked per platform column, because the two columns differ for the move
   * actions and a collision can hide in either one alone.
   */
  it("never gives two actions the same default accelerator, on either platform", () => {
    for (const column of ["macAccelerator", "otherAccelerator"] as const) {
      const byAccelerator = new Map<string, string[]>();
      for (const definition of SHORTCUT_DEFINITIONS) {
        const actions = byAccelerator.get(definition[column]) ?? [];
        actions.push(definition.action);
        byAccelerator.set(definition[column], actions);
      }
      const collisions = [...byAccelerator.entries()].filter(([, actions]) => actions.length > 1);
      expect(collisions, `${column} collisions: ${JSON.stringify(collisions)}`).toEqual([]);
    }
  });
});

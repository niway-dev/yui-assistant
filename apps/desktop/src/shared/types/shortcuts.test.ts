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
      macAccelerator: "CommandOrControl+Shift+\\",
      otherAccelerator: "CommandOrControl+Shift+\\",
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

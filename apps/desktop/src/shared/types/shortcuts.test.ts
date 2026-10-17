import { describe, expect, it } from "vitest";
import { SHORTCUT_ACTIONS, SHORTCUT_DEFINITIONS } from "./shortcuts";

describe("SHORTCUT_ACTIONS", () => {
  it("contains exactly the three kept actions", () => {
    expect([...SHORTCUT_ACTIONS].sort()).toEqual(
      ["askAboutTheCall", "captureScreenshot", "togglePanel"].sort(),
    );
  });
});

describe("SHORTCUT_DEFINITIONS", () => {
  const accelerators = (action: string): (string | undefined)[] => {
    const definition = SHORTCUT_DEFINITIONS.find((d) => d.action === action);
    return [definition?.macAccelerator, definition?.otherAccelerator];
  };

  it("binds hide/show to CommandOrControl+\\ on both platforms", () => {
    expect(accelerators("togglePanel")).toEqual(["CommandOrControl+\\", "CommandOrControl+\\"]);
  });

  it("binds Assist me to CommandOrControl+Return on both platforms", () => {
    expect(accelerators("askAboutTheCall")).toEqual([
      "CommandOrControl+Return",
      "CommandOrControl+Return",
    ]);
  });

  it("binds Assist me with a screenshot to CommandOrControl+Shift+Return on both platforms", () => {
    expect(accelerators("captureScreenshot")).toEqual([
      "CommandOrControl+Shift+Return",
      "CommandOrControl+Shift+Return",
    ]);
  });

  it("has exactly one definition per action in SHORTCUT_ACTIONS, no more and no fewer", () => {
    expect(SHORTCUT_DEFINITIONS.map((d) => d.action).sort()).toEqual([...SHORTCUT_ACTIONS].sort());
  });

  /**
   * `globalShortcut.register` binds one accelerator to one callback: give two
   * actions the same default and the first to register wins while the second
   * fails silently, so an action ships dead and the editor still shows it
   * bound. Checked per platform column.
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

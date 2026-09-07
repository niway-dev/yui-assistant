import { describe, expect, it } from "vitest";
import { SHORTCUT_DEFINITIONS } from "@shared/types";
import { formatAccelerator, recordedHotkeyToAccelerator } from "./shortcut-accelerator";

describe("recordedHotkeyToAccelerator", () => {
  it("converts the platform-adaptive Mod token to CommandOrControl", () => {
    expect(recordedHotkeyToAccelerator("Mod+M")).toBe("CommandOrControl+M");
  });

  it("converts Mod combined with another modifier", () => {
    expect(recordedHotkeyToAccelerator("Mod+Shift+S")).toBe("CommandOrControl+Shift+S");
  });

  it("passes canonical modifiers through unchanged (Control, Alt, Shift, Meta)", () => {
    expect(recordedHotkeyToAccelerator("Control+Alt+Up")).toBe("Control+Alt+Up");
    expect(recordedHotkeyToAccelerator("Meta+/")).toBe("Meta+/");
  });

  it("renames arrow keys to Electron's Up/Down/Left/Right", () => {
    expect(recordedHotkeyToAccelerator("Alt+ArrowUp")).toBe("Alt+Up");
    expect(recordedHotkeyToAccelerator("Control+ArrowDown")).toBe("Control+Down");
    expect(recordedHotkeyToAccelerator("Control+ArrowLeft")).toBe("Control+Left");
    expect(recordedHotkeyToAccelerator("Control+ArrowRight")).toBe("Control+Right");
  });

  it("passes named editing/navigation keys through unchanged", () => {
    expect(recordedHotkeyToAccelerator("Control+Enter")).toBe("Control+Enter");
    expect(recordedHotkeyToAccelerator("Control+Escape")).toBe("Control+Escape");
    expect(recordedHotkeyToAccelerator("Control+Home")).toBe("Control+Home");
  });

  it("passes a four-modifier combination through in order", () => {
    expect(recordedHotkeyToAccelerator("Control+Alt+Shift+Meta+A")).toBe(
      "Control+Alt+Shift+Meta+A",
    );
  });

  it("rejects an empty string — TanStack's own 'cleared' signal", () => {
    expect(recordedHotkeyToAccelerator("")).toBeNull();
  });

  it("rejects a bare key with no modifier at all", () => {
    expect(recordedHotkeyToAccelerator("A")).toBeNull();
  });

  it("rejects an unrecognized modifier token rather than guessing", () => {
    expect(recordedHotkeyToAccelerator("Foo+A")).toBeNull();
  });
});

describe("formatAccelerator", () => {
  it("writes macOS accelerators in macOS's own alphabet, with no separators", () => {
    expect(formatAccelerator("CommandOrControl+Shift+\\", "mac")).toBe("⌘⇧\\");
    // macOS writes the arrow, never the word — the same reason Alt is ⌥.
    expect(formatAccelerator("Alt+Up", "mac")).toBe("⌥↑");
    expect(formatAccelerator("CommandOrControl+Return", "mac")).toBe("⌘↩");
  });

  it("writes Windows and Linux accelerators with their own words and separators", () => {
    expect(formatAccelerator("CommandOrControl+Shift+\\", "windows")).toBe("Ctrl+Shift+\\");
    expect(formatAccelerator("Control+Up", "linux")).toBe("Ctrl+Up");
    expect(formatAccelerator("Alt+Up", "windows")).toBe("Alt+Up");
  });

  it("never writes Alt on a Mac, for any accelerator in the shipped set", () => {
    for (const d of SHORTCUT_DEFINITIONS) {
      expect(formatAccelerator(d.macAccelerator, "mac")).not.toContain("Alt");
      expect(formatAccelerator(d.macAccelerator, "mac")).not.toContain("Ctrl");
    }
  });

  it("leaves an unrecognized token as-is rather than dropping it", () => {
    expect(formatAccelerator("F13", "mac")).toBe("F13");
    expect(formatAccelerator("F13", "windows")).toBe("F13");
  });
});

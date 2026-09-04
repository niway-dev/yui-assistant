import { describe, expect, it } from "vitest";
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
  it("renders CommandOrControl as a combined Ctrl/⌘ label", () => {
    expect(formatAccelerator("CommandOrControl+M")).toBe("Ctrl/⌘ + M");
  });

  it("renders platform-specific modifiers with their own labels", () => {
    expect(formatAccelerator("Alt+Up")).toBe("Alt + Up");
    expect(formatAccelerator("Control+Up")).toBe("Ctrl + Up");
  });

  it("leaves an unrecognized token as-is rather than dropping it", () => {
    expect(formatAccelerator("F13")).toBe("F13");
  });
});

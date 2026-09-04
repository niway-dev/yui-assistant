import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ShortcutSettings } from "@shared/types";
import { beforeEach, describe, expect, it } from "vitest";
import { SettingsStore } from "./settings-store";

const DEFAULT_SHORTCUTS: ShortcutSettings = {
  moveOverlayUp: "Alt+Up",
  moveOverlayDown: "Alt+Down",
  moveOverlayLeft: "Alt+Left",
  moveOverlayRight: "Alt+Right",
  toggleVisibility: "CommandOrControl+\\",
  toggleClickThrough: "CommandOrControl+M",
};

describe("SettingsStore", () => {
  let filePath: string;

  beforeEach(() => {
    filePath = join(mkdtempSync(join(tmpdir(), "desktop-settings-")), "settings.json");
  });

  function store(): SettingsStore {
    return new SettingsStore(filePath, DEFAULT_SHORTCUTS);
  }

  it("starts from defaults when no file exists", () => {
    expect(store().get()).toEqual({ locale: "en", theme: "system", shortcuts: DEFAULT_SHORTCUTS });
  });

  it("persists an update and reloads it in a new instance", () => {
    store().update({ locale: "es", theme: "dark" });

    expect(store().get()).toEqual({ locale: "es", theme: "dark", shortcuts: DEFAULT_SHORTCUTS });
  });

  it("merges a partial update instead of replacing the file", () => {
    const s = store();
    s.update({ theme: "light" });

    expect(s.update({ locale: "es" })).toEqual({
      locale: "es",
      theme: "light",
      shortcuts: DEFAULT_SHORTCUTS,
    });
  });

  it("falls back to defaults when the file is corrupt rather than throwing", () => {
    writeFileSync(filePath, "{ not json");

    expect(store().get()).toEqual({ locale: "en", theme: "system", shortcuts: DEFAULT_SHORTCUTS });
  });

  it("repairs unknown values field by field", () => {
    writeFileSync(filePath, JSON.stringify({ locale: "fr", theme: "neon" }));

    expect(store().get()).toEqual({ locale: "en", theme: "system", shortcuts: DEFAULT_SHORTCUTS });
  });

  it("normalizes a region locale to its supported base", () => {
    writeFileSync(filePath, JSON.stringify({ locale: "es-419", theme: "dark" }));

    expect(store().get()).toEqual({ locale: "es", theme: "dark", shortcuts: DEFAULT_SHORTCUTS });
  });

  it("hands out copies, so a caller cannot mutate the cache", () => {
    const s = store();
    const settings = s.get();
    settings.theme = "dark";
    settings.shortcuts.moveOverlayUp = "Control+Up";

    expect(s.get().theme).toBe("system");
    expect(s.get().shortcuts.moveOverlayUp).toBe("Alt+Up");
  });

  it("writes valid JSON to disk", () => {
    store().update({ locale: "es" });

    expect(JSON.parse(readFileSync(filePath, "utf8"))).toEqual({
      locale: "es",
      theme: "system",
      shortcuts: DEFAULT_SHORTCUTS,
    });
  });

  describe("shortcuts", () => {
    it("persists a rebinding and reloads it in a new instance", () => {
      store().update({
        shortcuts: { ...DEFAULT_SHORTCUTS, toggleClickThrough: "CommandOrControl+K" },
      });

      expect(store().get().shortcuts.toggleClickThrough).toBe("CommandOrControl+K");
    });

    it("falls back to that action's default when its value is corrupted, leaving every other action untouched", () => {
      writeFileSync(
        filePath,
        JSON.stringify({
          locale: "en",
          theme: "system",
          shortcuts: { ...DEFAULT_SHORTCUTS, moveOverlayUp: 12345, toggleVisibility: "" },
        }),
      );

      expect(store().get().shortcuts).toEqual({
        ...DEFAULT_SHORTCUTS,
        moveOverlayUp: DEFAULT_SHORTCUTS.moveOverlayUp,
        toggleVisibility: DEFAULT_SHORTCUTS.toggleVisibility,
      });
    });

    it("falls back to every default when the whole shortcuts field is missing or not an object", () => {
      writeFileSync(filePath, JSON.stringify({ locale: "en", theme: "system", shortcuts: "nope" }));

      expect(store().get().shortcuts).toEqual(DEFAULT_SHORTCUTS);
    });

    it("drops an unknown persisted action rather than carrying it forward", () => {
      writeFileSync(
        filePath,
        JSON.stringify({
          locale: "en",
          theme: "system",
          shortcuts: { ...DEFAULT_SHORTCUTS, emergencyErase: "CommandOrControl+Shift+E" },
        }),
      );

      expect(store().get().shortcuts).not.toHaveProperty("emergencyErase");
    });
  });
});

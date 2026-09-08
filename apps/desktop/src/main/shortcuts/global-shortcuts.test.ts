import type { ShortcutSettings } from "@shared/types";
import { globalShortcut } from "electron";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { registerGlobalShortcuts } from "./global-shortcuts";

/**
 * `global-shortcuts.ts`, unlike `content-protection-gate.ts` and
 * `platform-overlay-actions.ts`, genuinely has to call a live Electron API
 * (it needs `globalShortcut.register`'s real return value to know whether a
 * binding took) — there is no way to express "try to register, and tell me
 * if it worked" as inert data the way `platformOverlayActions` describes
 * *which* calls to make without invoking them. So this file mocks the
 * `electron` module itself, the standard way to unit-test main-process code
 * against Electron's API without a live Electron process — in spirit the
 * same goal as those two files (no live Electron process required to run
 * this suite), achieved with the technique this file's actual job requires.
 */
vi.mock("electron", () => ({
  globalShortcut: {
    register: vi.fn(),
    unregisterAll: vi.fn(),
  },
}));

const mockRegister = vi.mocked(globalShortcut.register);
const mockUnregisterAll = vi.mocked(globalShortcut.unregisterAll);

const SETTINGS: ShortcutSettings = {
  moveWidgetUp: "Alt+Up",
  moveWidgetDown: "Alt+Down",
  moveWidgetLeft: "Alt+Left",
  moveWidgetRight: "Alt+Right",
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
};

function handlers() {
  return {
    moveWidgetUp: vi.fn(),
    moveWidgetDown: vi.fn(),
    moveWidgetLeft: vi.fn(),
    moveWidgetRight: vi.fn(),
    toggleClickThrough: vi.fn(),
    captureScreenshot: vi.fn(),
    previousAnswer: vi.fn(),
    nextAnswer: vi.fn(),
    scrollThreadUp: vi.fn(),
    scrollThreadDown: vi.fn(),
    togglePanel: vi.fn(),
    showBaseApp: vi.fn(),
    gatherWindows: vi.fn(),
    askAboutTheCall: vi.fn(),
  };
}

describe("registerGlobalShortcuts", () => {
  beforeEach(() => {
    mockRegister.mockReset();
    mockUnregisterAll.mockReset();
    mockRegister.mockReturnValue(true);
  });

  it("registers every action's accelerator with its own handler on construction", () => {
    const h = handlers();
    registerGlobalShortcuts({ getShortcuts: () => SETTINGS, handlers: h });

    expect(mockRegister).toHaveBeenCalledTimes(14);
    expect(mockRegister).toHaveBeenCalledWith("Alt+Up", h.moveWidgetUp);
    expect(mockRegister).toHaveBeenCalledWith("CommandOrControl+M", h.toggleClickThrough);
    expect(mockRegister).toHaveBeenCalledWith("CommandOrControl+\\", h.togglePanel);
    expect(mockRegister).toHaveBeenCalledWith("CommandOrControl+Shift+H", h.showBaseApp);
    expect(mockRegister).toHaveBeenCalledWith("Alt+Shift+G", h.gatherWindows);
    expect(mockRegister).toHaveBeenCalledWith("CommandOrControl+Shift+A", h.askAboutTheCall);
  });

  it("unregisters everything before re-registering, both on construction and on apply()", () => {
    const shortcuts = registerGlobalShortcuts({
      getShortcuts: () => SETTINGS,
      handlers: handlers(),
    });
    expect(mockUnregisterAll).toHaveBeenCalledTimes(1);

    shortcuts.apply();
    expect(mockUnregisterAll).toHaveBeenCalledTimes(2);
    expect(mockRegister).toHaveBeenCalledTimes(28);
  });

  it("captures a false return (owned by another app) in the status map, per action", () => {
    mockRegister.mockImplementation((accelerator) => accelerator !== "CommandOrControl+M");

    const shortcuts = registerGlobalShortcuts({
      getShortcuts: () => SETTINGS,
      handlers: handlers(),
    });

    const status = shortcuts.getStatus();
    expect(status.toggleClickThrough).toBe(false);
    expect(status.togglePanel).toBe(true);
    expect(status.moveWidgetUp).toBe(true);
  });

  it("captures a thrown error (malformed accelerator) as a false status, without throwing", () => {
    mockRegister.mockImplementation((accelerator) => {
      if (accelerator === "Alt+Up") throw new Error("bad accelerator");
      return true;
    });

    let shortcuts: ReturnType<typeof registerGlobalShortcuts> | undefined;
    expect(() => {
      shortcuts = registerGlobalShortcuts({ getShortcuts: () => SETTINGS, handlers: handlers() });
    }).not.toThrow();

    expect(shortcuts?.getStatus().moveWidgetUp).toBe(false);
  });

  it("re-reads getShortcuts() on every apply(), so a rebinding takes effect", () => {
    let current = SETTINGS;
    const shortcuts = registerGlobalShortcuts({
      getShortcuts: () => current,
      handlers: handlers(),
    });

    current = { ...SETTINGS, toggleClickThrough: "CommandOrControl+K" };
    shortcuts.apply();

    expect(mockRegister).toHaveBeenCalledWith("CommandOrControl+K", expect.any(Function));
  });

  it("unregisterAll() releases every shortcut without re-registering", () => {
    const shortcuts = registerGlobalShortcuts({
      getShortcuts: () => SETTINGS,
      handlers: handlers(),
    });
    mockRegister.mockClear();
    mockUnregisterAll.mockClear();

    shortcuts.unregisterAll();

    expect(mockUnregisterAll).toHaveBeenCalledTimes(1);
    expect(mockRegister).not.toHaveBeenCalled();
  });

  it("getStatus() hands out a copy, so a caller cannot mutate internal state", () => {
    const shortcuts = registerGlobalShortcuts({
      getShortcuts: () => SETTINGS,
      handlers: handlers(),
    });

    const status = shortcuts.getStatus();
    status.moveWidgetUp = false;

    expect(shortcuts.getStatus().moveWidgetUp).toBe(true);
  });
});

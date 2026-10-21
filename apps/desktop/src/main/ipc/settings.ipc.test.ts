import { BrowserWindow, ipcMain } from "electron";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  DEFAULT_LLM_MODEL_ID,
  IPC_CHANNELS,
  LLM_CATALOG,
  SETTINGS_PATCH_FIELDS,
  type AppSettings,
  type ShortcutSettings,
} from "@shared/types";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { SettingsStore } from "../infrastructure/settings-store";
import { registerSettingsIpc } from "./settings.ipc";

/** Same pattern as `models.ipc.test.ts`: unit-test a module that calls live Electron APIs without a live Electron process. */
vi.mock("electron", () => ({
  ipcMain: { handle: vi.fn() },
  BrowserWindow: { getAllWindows: vi.fn(() => []) },
  nativeTheme: { themeSource: "system" },
}));

type Handler = (event: unknown, ...args: unknown[]) => unknown;

function handlerFor(channel: string): Handler {
  for (const call of vi.mocked(ipcMain.handle).mock.calls) {
    if (call[0] === channel) return call[1] as Handler;
  }
  throw new Error(`no handler registered for ${channel}`);
}

const DEFAULT_SHORTCUTS: ShortcutSettings = {
  togglePanel: "CommandOrControl+\\",
  askAboutTheCall: "CommandOrControl+Return",
  captureScreenshot: "CommandOrControl+Shift+Return",
};

/** Some catalog entry other than the default, so the round-trip test does not hardcode which one — it only needs to differ. */
const OTHER_LLM_MODEL_ID = LLM_CATALOG.models.find((m) => m.id !== DEFAULT_LLM_MODEL_ID)!.id;

let filePath: string;

beforeEach(() => {
  vi.mocked(ipcMain.handle).mockClear();
  vi.mocked(BrowserWindow.getAllWindows).mockClear();
  filePath = join(mkdtempSync(join(tmpdir(), "desktop-settings-ipc-")), "settings.json");
});

function register(): SettingsStore {
  const store = new SettingsStore(filePath, DEFAULT_SHORTCUTS);
  registerSettingsIpc(store);
  return store;
}

/**
 * The regression this file exists to close: `settings.ipc.ts`'s `validate()`
 * is the only gate deciding which fields a renderer patch may change. It was
 * a hand-maintained allow-list that forgot `localReasoningModelId` for an
 * entire task (task-5-review.md, C1) — the write silently no-opped and
 * nothing in the suite caught it, because the renderer test fake modelled no
 * allow-list at all. This file exercises the *real* handler, not a fake, so
 * a field left off the allow-list fails here even if every other test in the
 * repo stays green.
 */
describe("settings IPC — settings:update", () => {
  it("persists a known field and returns it in the same response", async () => {
    const store = register();
    const handler = handlerFor(IPC_CHANNELS.settingsUpdate);

    const result = (await handler(
      {},
      { localReasoningModelId: OTHER_LLM_MODEL_ID },
    )) as AppSettings;

    expect(result.localReasoningModelId).toBe(OTHER_LLM_MODEL_ID);
    expect(store.get().localReasoningModelId).toBe(OTHER_LLM_MODEL_ID);
  });

  it("rejects a field that is not on the allow-list — the patch is silently dropped, not applied", async () => {
    const store = register();
    const handler = handlerFor(IPC_CHANNELS.settingsUpdate);

    const result = (await handler({}, { someUnknownField: "attacker-controlled" })) as AppSettings;

    expect(result).not.toHaveProperty("someUnknownField");
    expect(store.get()).not.toHaveProperty("someUnknownField");
    // The rest of the settings are untouched — a stray field must not reset anything.
    expect(store.get().localReasoningModelId).toBe(DEFAULT_LLM_MODEL_ID);
  });

  it("rejects a known field carrying an invalid value, with nothing persisted", async () => {
    const store = register();
    const handler = handlerFor(IPC_CHANNELS.settingsUpdate);

    expect(() => handler({}, { localReasoningModelId: "not-a-real-catalog-entry" })).toThrow(
      /invalid value for settings field "localReasoningModelId"/i,
    );
    expect(store.get().localReasoningModelId).toBe(DEFAULT_LLM_MODEL_ID);
  });

  // ADR-0068: cloud answers are "Coming soon"; Settings draws them disabled,
  // and main refuses one that arrives anyway.
  it("refuses a cloud reasoning or recap mode, and stores nothing", () => {
    const store = register();
    const handler = handlerFor(IPC_CHANNELS.settingsUpdate);

    for (const mode of ["gemini", "openai", "anthropic"]) {
      expect(() => handler({}, { reasoningMode: mode })).toThrow(
        /invalid value for settings field "reasoningMode"/i,
      );
      expect(() => handler({}, { recapReasoningMode: mode })).toThrow(
        /invalid value for settings field "recapReasoningMode"/i,
      );
    }
    expect(store.get()).toMatchObject({
      reasoningMode: "local-llama",
      recapReasoningMode: "local-llama",
    });
  });

  it("round-trips every AppSettings field the renderer is allowed to change", async () => {
    const store = register();
    const handler = handlerFor(IPC_CHANNELS.settingsUpdate);

    // One representative valid value per field in `SETTINGS_PATCH_FIELDS`,
    // typed to require exactly that field set — not a hand-maintained
    // literal a reader has to keep in sync by eye. A field added to the
    // shared allow-list without a value added here fails to *compile*
    // (`Type '...' is missing the following properties...`), so "every"
    // in this test's name stays true instead of merely being true today
    // (N5, task-5-rereview.md).
    const valueFor: { [K in (typeof SETTINGS_PATCH_FIELDS)[number]]: AppSettings[K] } = {
      locale: "es",
      theme: "dark",
      audioMode: "microphone",
      captureDisplayId: "42",
      hasCompletedOnboarding: true,
      setupVersion: 1,
      transcriptionMode: "local-parakeet",
      reasoningMode: "local-llama",
      localReasoningModelId: OTHER_LLM_MODEL_ID,
      recapReasoningMode: "local-llama",
      microphoneDeviceId: "usb-mic-1",
    };
    const patch: Partial<AppSettings> = Object.fromEntries(
      SETTINGS_PATCH_FIELDS.map((field) => [field, valueFor[field]]),
    );

    const result = (await handler({}, patch)) as AppSettings;

    for (const field of SETTINGS_PATCH_FIELDS) {
      expect(result[field]).toEqual(valueFor[field]);
      expect(store.get()[field]).toEqual(valueFor[field]);
    }
  });
});

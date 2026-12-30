import { BrowserWindow, ipcMain } from "electron";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  defaultAnswerPreferences,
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
const OTHER_LOCAL_ANSWERS = {
  version: 1,
  tier: "LOCAL",
  vendor: "LLAMA_CPP",
  modelId: OTHER_LLM_MODEL_ID,
  localModelId: OTHER_LLM_MODEL_ID,
} as const;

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
 * a hand-maintained allow-list that forgot a model-selection field for an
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

    const result = (await handler({}, { answers: OTHER_LOCAL_ANSWERS })) as AppSettings;

    expect(result.answers).toEqual(OTHER_LOCAL_ANSWERS);
    expect(store.get().answers).toEqual(OTHER_LOCAL_ANSWERS);
  });

  it("rejects a field that is not on the allow-list — the patch is silently dropped, not applied", async () => {
    const store = register();
    const handler = handlerFor(IPC_CHANNELS.settingsUpdate);

    const result = (await handler({}, { someUnknownField: "attacker-controlled" })) as AppSettings;

    expect(result).not.toHaveProperty("someUnknownField");
    expect(store.get()).not.toHaveProperty("someUnknownField");
    // The rest of the settings are untouched — a stray field must not reset anything.
    expect(store.get().answers).toEqual(defaultAnswerPreferences(DEFAULT_LLM_MODEL_ID));
  });

  it("rejects a known field carrying an invalid value, with nothing persisted", async () => {
    const store = register();
    const handler = handlerFor(IPC_CHANNELS.settingsUpdate);

    expect(() =>
      handler({}, { answers: { ...OTHER_LOCAL_ANSWERS, modelId: "not-a-real-catalog-entry" } }),
    ).toThrow(/invalid value for settings field "answers"/i);
    expect(store.get().answers).toEqual(defaultAnswerPreferences(DEFAULT_LLM_MODEL_ID));
  });

  // ADR-0069: Cloud is "coming soon" in the tree; the picker draws it disabled,
  // and main refuses one that arrives anyway.
  it("refuses answers on CLOUD/YUI, as the main selection or as the recap, and stores nothing", () => {
    const store = register();
    const handler = handlerFor(IPC_CHANNELS.settingsUpdate);
    const cloud = { tier: "CLOUD", vendor: "YUI", modelId: "yui-cloud" } as const;

    expect(() => handler({}, { answers: { version: 1, ...cloud } })).toThrow(
      /invalid value for settings field "answers"/i,
    );
    expect(() => handler({}, { answers: { ...OTHER_LOCAL_ANSWERS, recap: cloud } })).toThrow(
      /invalid value for settings field "answers"/i,
    );
    expect(store.get().answers).toEqual(defaultAnswerPreferences(DEFAULT_LLM_MODEL_ID));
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
      answers: OTHER_LOCAL_ANSWERS,
      microphoneDeviceId: "usb-mic-1",
      saveCallAudio: true,
      liveCaptions: true,
      speakerDiarizationEnabled: false,
      callAudioConsentAcknowledged: true,
      callAudioRetentionDays: 90,
      callAudioPromptSeen: true,
      callAudioFirstStartNoteSeen: true,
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

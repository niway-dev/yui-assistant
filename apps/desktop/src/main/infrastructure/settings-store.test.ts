import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  CURRENT_SETUP_VERSION,
  DEFAULT_TRANSCRIPTION_MODE,
  DEFAULT_LLM_MODEL_ID,
  LLM_CATALOG,
  llmCatalogEntry,
  type ShortcutSettings,
} from "@shared/types";
import { beforeEach, describe, expect, it } from "vitest";
import { SettingsStore } from "./settings-store";

/** Some other catalog entry, so the "persists a selection" test does not hardcode which one — it only needs to differ from the default. */

/** Same idea, for the LLM catalog — it must have at least two entries for this to be meaningful. */
const OTHER_LLM_MODEL_ID = LLM_CATALOG.models.find((m) => m.id !== DEFAULT_LLM_MODEL_ID)!.id;

const DEFAULT_SHORTCUTS: ShortcutSettings = {
  togglePanel: "CommandOrControl+\\",
  askAboutTheCall: "CommandOrControl+Return",
  captureScreenshot: "CommandOrControl+Shift+Return",
};

describe("SettingsStore", () => {
  let filePath: string;

  beforeEach(() => {
    filePath = join(mkdtempSync(join(tmpdir(), "desktop-settings-")), "settings.json");
  });

  function store(): SettingsStore {
    return new SettingsStore(filePath, DEFAULT_SHORTCUTS);
  }

  const DEFAULTS = {
    locale: "en",
    theme: "system",
    shortcuts: DEFAULT_SHORTCUTS,
    audioMode: "both",
    captureDisplayId: null,
    hasCompletedOnboarding: false,
    setupVersion: 0,
    transcriptionMode: "local-parakeet",
    // Both halves run on this machine by default (ADR-0018): a fresh install
    // holds no Gemini API key, so defaulting to that provider shipped the app
    // pointing at something it could not reach.
    reasoningMode: "local-llama",
    localReasoningModelId: DEFAULT_LLM_MODEL_ID,
    recapReasoningMode: "local-llama",
    microphoneDeviceId: null,
  } as const;

  it("starts from defaults when no file exists", () => {
    expect(store().get()).toEqual(DEFAULTS);
  });

  it("persists an update and reloads it in a new instance", () => {
    store().update({ locale: "es", theme: "dark" });

    expect(store().get()).toEqual({ ...DEFAULTS, locale: "es", theme: "dark" });
  });

  it("merges a partial update instead of replacing the file", () => {
    const s = store();
    s.update({ theme: "light" });

    expect(s.update({ locale: "es" })).toEqual({ ...DEFAULTS, locale: "es", theme: "light" });
  });

  it("falls back to defaults when the file is corrupt rather than throwing", () => {
    writeFileSync(filePath, "{ not json");

    expect(store().get()).toEqual(DEFAULTS);
  });

  it("repairs unknown values field by field", () => {
    writeFileSync(
      filePath,
      JSON.stringify({
        locale: "fr",
        theme: "neon",
        audioMode: "stereo",
        hasCompletedOnboarding: "yes",
      }),
    );

    expect(store().get()).toEqual(DEFAULTS);
  });

  it("normalizes a region locale to its supported base", () => {
    writeFileSync(filePath, JSON.stringify({ locale: "es-419", theme: "dark" }));

    expect(store().get()).toEqual({ ...DEFAULTS, locale: "es", theme: "dark" });
  });

  it("hands out copies, so a caller cannot mutate the cache", () => {
    const s = store();
    const settings = s.get();
    settings.theme = "dark";
    settings.shortcuts.togglePanel = "Control+K";

    expect(s.get().theme).toBe("system");
    expect(s.get().shortcuts.togglePanel).toBe(DEFAULT_SHORTCUTS.togglePanel);
  });

  it("writes valid JSON to disk", () => {
    store().update({ locale: "es" });

    expect(JSON.parse(readFileSync(filePath, "utf8"))).toEqual({ ...DEFAULTS, locale: "es" });
  });

  describe("audioMode", () => {
    it("persists a valid mode and reloads it in a new instance", () => {
      store().update({ audioMode: "microphone" });

      expect(store().get().audioMode).toBe("microphone");
    });

    it("falls back to the default when the persisted value is not a known mode", () => {
      writeFileSync(filePath, JSON.stringify({ audioMode: "stereo" }));

      expect(store().get().audioMode).toBe("both");
    });
  });

  describe("captureDisplayId", () => {
    it("persists a chosen display id", () => {
      store().update({ captureDisplayId: "2" });

      expect(store().get().captureDisplayId).toBe("2");
    });

    it("falls back to null (primary display) for a non-string or empty persisted value", () => {
      writeFileSync(filePath, JSON.stringify({ captureDisplayId: "" }));
      expect(store().get().captureDisplayId).toBeNull();

      writeFileSync(filePath, JSON.stringify({ captureDisplayId: 2 }));
      expect(store().get().captureDisplayId).toBeNull();
    });

    it("defaults to null — the primary display — until the user picks one explicitly", () => {
      expect(store().get().captureDisplayId).toBeNull();
    });
  });

  describe("hasCompletedOnboarding", () => {
    it("persists true once onboarding finishes", () => {
      store().update({ hasCompletedOnboarding: true });

      expect(store().get().hasCompletedOnboarding).toBe(true);
    });

    it("defaults to false, so a fresh install shows onboarding", () => {
      expect(store().get().hasCompletedOnboarding).toBe(false);
    });
  });

  describe("setupVersion", () => {
    it("defaults to 0 — a fresh install has not saved the guided setup", () => {
      expect(store().get().setupVersion).toBe(0);
    });

    it("an existing user who only finished the permission onboarding is not marked as set up", () => {
      // A settings file written before the guided setup existed.
      writeFileSync(
        filePath,
        JSON.stringify({ hasCompletedOnboarding: true, transcriptionMode: "local-parakeet" }),
      );

      const settings = store().get();
      expect(settings.hasCompletedOnboarding).toBe(true);
      expect(settings.setupVersion).toBe(0);
    });

    it("persists the version the wizard saved", () => {
      store().update({ setupVersion: CURRENT_SETUP_VERSION });

      expect(store().get().setupVersion).toBe(CURRENT_SETUP_VERSION);
    });

    it.each([-1, 1.5, "1", CURRENT_SETUP_VERSION + 1, null])(
      "repairs an invalid stored value (%s) to 0 rather than trusting it",
      (stored) => {
        writeFileSync(filePath, JSON.stringify({ setupVersion: stored }));

        expect(store().get().setupVersion).toBe(0);
      },
    );
  });

  describe("shortcuts", () => {
    it("persists a rebinding and reloads it in a new instance", () => {
      store().update({
        shortcuts: { ...DEFAULT_SHORTCUTS, togglePanel: "CommandOrControl+K" },
      });

      expect(store().get().shortcuts.togglePanel).toBe("CommandOrControl+K");
    });

    it("falls back to that action's default when its value is corrupted, leaving every other action untouched", () => {
      writeFileSync(
        filePath,
        JSON.stringify({
          locale: "en",
          theme: "system",
          shortcuts: { ...DEFAULT_SHORTCUTS, togglePanel: 12345, captureScreenshot: "" },
        }),
      );

      expect(store().get().shortcuts).toEqual({
        ...DEFAULT_SHORTCUTS,
        togglePanel: DEFAULT_SHORTCUTS.togglePanel,
        captureScreenshot: DEFAULT_SHORTCUTS.captureScreenshot,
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

    it("upgrades a stored retired default to the current one, and keeps a real rebinding", () => {
      writeFileSync(
        filePath,
        JSON.stringify({
          locale: "en",
          theme: "system",
          shortcuts: {
            ...DEFAULT_SHORTCUTS,
            askAboutTheCall: "CommandOrControl+Shift+A",
            captureScreenshot: "CommandOrControl+Return",
            togglePanel: "Control+K",
          },
        }),
      );

      expect(store().get().shortcuts).toEqual({
        ...DEFAULT_SHORTCUTS,
        togglePanel: "Control+K",
      });
    });

    it("drops a persisted action that was removed from the set", () => {
      writeFileSync(
        filePath,
        JSON.stringify({
          locale: "en",
          theme: "system",
          shortcuts: {
            ...DEFAULT_SHORTCUTS,
            moveWidgetUp: "Command+Alt+Up",
            gatherWindows: "Alt+Shift+G",
          },
        }),
      );

      expect(store().get().shortcuts).toEqual(DEFAULT_SHORTCUTS);
    });
  });

  describe("a retired transcription mode", () => {
    it("reads a stored local-whisper as the engine that replaced it", () => {
      // ADR-0025 removed that engine. Without the migration the store hands
      // out a mode `transcriptionEngineFor` throws on, at launch.
      writeFileSync(filePath, JSON.stringify({ transcriptionMode: "local-parakeet" }));

      expect(store().get().transcriptionMode).toBe("local-parakeet");
    });

    it("still falls back to the default for a value that was never a mode", () => {
      writeFileSync(filePath, JSON.stringify({ transcriptionMode: "not-a-mode" }));

      expect(store().get().transcriptionMode).toBe(DEFAULT_TRANSCRIPTION_MODE);
    });
  });

  describe("localReasoningModelId", () => {
    it("persists a catalog selection and reloads it in a new instance", () => {
      store().update({ localReasoningModelId: OTHER_LLM_MODEL_ID });

      expect(store().get().localReasoningModelId).toBe(OTHER_LLM_MODEL_ID);
    });

    it("defaults to the catalog's own first entry when the field is missing", () => {
      expect(store().get().localReasoningModelId).toBe(DEFAULT_LLM_MODEL_ID);
    });

    // Selecting an entry the catalog has not verified yet is allowed — the
    // same "not on disk yet is a statement of intent" allowance
    // `transcriptionModelId` already has (`AppSettings`'s own doc comment).
    it("accepts an unverified catalog entry as a selection", () => {
      const unverified = LLM_CATALOG.models.find((m) => !m.verified);
      expect(unverified, "this test is pointless once every entry is verified").toBeDefined();

      store().update({ localReasoningModelId: unverified!.id });

      expect(store().get().localReasoningModelId).toBe(unverified!.id);
    });

    it("falls back to the default when the persisted id is not a catalog entry", () => {
      const bogusId = "not-a-real-model";
      expect(llmCatalogEntry(bogusId)).toBeNull();
      writeFileSync(filePath, JSON.stringify({ localReasoningModelId: bogusId }));

      expect(store().get().localReasoningModelId).toBe(DEFAULT_LLM_MODEL_ID);
    });

    it("falls back to the default when the field is not a string", () => {
      writeFileSync(filePath, JSON.stringify({ localReasoningModelId: 42 }));

      expect(store().get().localReasoningModelId).toBe(DEFAULT_LLM_MODEL_ID);
    });
  });

  describe("recapReasoningMode", () => {
    it("reads local-llama when the field is missing from the file", () => {
      writeFileSync(filePath, JSON.stringify({}));

      expect(store().get().recapReasoningMode).toBe("local-llama");
    });

    it("falls back to local-llama when the persisted value is invalid", () => {
      writeFileSync(filePath, JSON.stringify({ recapReasoningMode: "cloud" }));

      expect(store().get().recapReasoningMode).toBe("local-llama");
    });

    it("persists a selection and reloads it in a new instance", () => {
      store().update({ recapReasoningMode: "local-llama" });

      expect(store().get().recapReasoningMode).toBe("local-llama");
      expect(JSON.parse(readFileSync(filePath, "utf8")).recapReasoningMode).toBe("local-llama");
    });
  });

  // Cloud answers are "Coming soon" (ADR-0068): a cloud mode saved before
  // then must not leave the app pointed at a provider every Ask refuses.
  describe("a cloud reasoning mode stored before cloud answers were paused", () => {
    for (const mode of ["gemini", "openai", "anthropic"] as const) {
      it(`reads a stored ${mode} as local-llama, for answers and recaps alike`, () => {
        writeFileSync(filePath, JSON.stringify({ reasoningMode: mode, recapReasoningMode: mode }));

        expect(store().get()).toMatchObject({
          reasoningMode: "local-llama",
          recapReasoningMode: "local-llama",
        });
      });
    }

    it("writes the local mode back on the next save, keeping every other stored choice", () => {
      writeFileSync(
        filePath,
        JSON.stringify({ reasoningMode: "anthropic", recapReasoningMode: "gemini", theme: "dark" }),
      );

      store().update({ audioMode: "microphone" });

      const written = JSON.parse(readFileSync(filePath, "utf8"));
      expect(written).toMatchObject({
        reasoningMode: "local-llama",
        recapReasoningMode: "local-llama",
        theme: "dark",
        audioMode: "microphone",
      });
    });

    it("never stores a cloud mode handed to update()", () => {
      store().update({ reasoningMode: "openai", recapReasoningMode: "anthropic" });

      expect(store().get()).toMatchObject({
        reasoningMode: "local-llama",
        recapReasoningMode: "local-llama",
      });
    });
  });

  describe("microphoneDeviceId", () => {
    it("is null when the field is missing from the file", () => {
      writeFileSync(filePath, JSON.stringify({}));

      expect(store().get().microphoneDeviceId).toBeNull();
    });

    it.each(["default", "communications", "", 7, {}])(
      "falls back to null for an alias or invalid value (%j)",
      (value) => {
        writeFileSync(filePath, JSON.stringify({ microphoneDeviceId: value }));

        expect(store().get().microphoneDeviceId).toBeNull();
      },
    );

    it("persists a concrete device id and clears it with null", () => {
      store().update({ microphoneDeviceId: "usb-mic-1" });
      expect(store().get().microphoneDeviceId).toBe("usb-mic-1");

      store().update({ microphoneDeviceId: null });
      expect(store().get().microphoneDeviceId).toBeNull();
    });
  });
});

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
import type { LogRecord } from "@shared/types/log";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { clearSinks, registerSink } from "../observability/log";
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
    // Answers run on this machine by default (ADR-0018): a fresh install
    // holds no Gemini API key, so defaulting to that provider shipped the app
    // pointing at something it could not reach.
    answers: {
      version: 1,
      tier: "LOCAL",
      vendor: "LLAMA_CPP",
      modelId: DEFAULT_LLM_MODEL_ID,
      localModelId: DEFAULT_LLM_MODEL_ID,
    },
    microphoneDeviceId: null,
    saveCallAudio: false,
    liveCaptions: true,
    speakerDiarizationEnabled: true,
    callAudioConsentAcknowledged: false,
    callAudioRetentionDays: 30,
    callAudioPromptSeen: false,
    callAudioFirstStartNoteSeen: false,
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

  describe("answers", () => {
    const LOCAL_OTHER = {
      version: 1,
      tier: "LOCAL",
      vendor: "LLAMA_CPP",
      modelId: OTHER_LLM_MODEL_ID,
      localModelId: OTHER_LLM_MODEL_ID,
    } as const;

    it("persists a local model selection and reloads it in a new instance", () => {
      store().update({ answers: LOCAL_OTHER });

      expect(store().get().answers).toEqual(LOCAL_OTHER);
      expect(JSON.parse(readFileSync(filePath, "utf8")).answers).toEqual(LOCAL_OTHER);
    });

    // Selecting an entry the catalog has not verified yet is allowed — "not on
    // disk yet" is a statement of intent, not an invalid selection.
    it("accepts an unverified catalog entry as a selection", () => {
      const unverified = LLM_CATALOG.models.find((m) => !m.verified);
      expect(unverified, "this test is pointless once every entry is verified").toBeDefined();

      store().update({
        answers: { ...LOCAL_OTHER, modelId: unverified!.id, localModelId: unverified!.id },
      });

      expect(store().get().answers.modelId).toBe(unverified!.id);
    });

    it("falls back to the local default when the persisted local model is not a catalog entry", () => {
      const bogusId = "not-a-real-model";
      expect(llmCatalogEntry(bogusId)).toBeNull();
      writeFileSync(
        filePath,
        JSON.stringify({ answers: { ...LOCAL_OTHER, modelId: bogusId, localModelId: bogusId } }),
      );

      expect(store().get().answers).toEqual(DEFAULTS.answers);
    });

    it("falls back to the local default when answers is not a record", () => {
      writeFileSync(filePath, JSON.stringify({ answers: 42 }));

      expect(store().get().answers).toEqual(DEFAULTS.answers);
    });

    it("reads a settings.json with no answers and no reasoningMode as the LOCAL default", () => {
      writeFileSync(filePath, JSON.stringify({ theme: "dark" }));

      expect(store().get().answers).toEqual({
        version: 1,
        tier: "LOCAL",
        vendor: "LLAMA_CPP",
        modelId: DEFAULT_LLM_MODEL_ID,
        localModelId: DEFAULT_LLM_MODEL_ID,
      });
    });

    it("keeps a stored CLOUD/YUI choice (does not rewrite it to LOCAL)", () => {
      const cloud = {
        version: 1,
        tier: "CLOUD",
        vendor: "YUI",
        modelId: "yui-cloud",
        localModelId: DEFAULT_LLM_MODEL_ID,
      };
      writeFileSync(filePath, JSON.stringify({ answers: cloud }));

      const s = store();
      expect(s.get().answers).toEqual(cloud);

      s.update({ audioMode: "microphone" });

      expect(JSON.parse(readFileSync(filePath, "utf8")).answers).toEqual(cloud);
    });

    it("never writes a key or any unknown field stored beside answers", () => {
      writeFileSync(
        filePath,
        JSON.stringify({ answers: { ...LOCAL_OTHER, apiKey: "sk-secret", token: "t" } }),
      );

      const s = store();
      s.update({ audioMode: "microphone" });

      expect(readFileSync(filePath, "utf8")).not.toContain("sk-secret");
      expect(s.get().answers).toEqual(LOCAL_OTHER);
    });

    describe("logging", () => {
      let records: LogRecord[];
      beforeEach(() => {
        records = [];
        clearSinks();
        registerSink({ name: "collector", write: (record) => records.push(record) });
      });
      afterEach(() => clearSinks());

      it("logs settings.answers.corrected with what it replaced, and nothing for a current file", () => {
        writeFileSync(filePath, JSON.stringify({ answers: { ...LOCAL_OTHER, modelId: "gone" } }));
        store();
        const corrected = records.filter((r) => r.event === "settings.answers.corrected");
        expect(corrected).toHaveLength(1);
        expect(corrected[0]?.fields).toMatchObject({ corrected: "answers.modelId:gone" });

        records.length = 0;
        writeFileSync(filePath, JSON.stringify({ answers: LOCAL_OTHER }));
        store();
        expect(records.filter((r) => r.event === "settings.answers.corrected")).toHaveLength(0);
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

  describe("live captions", () => {
    it("is on by default and persists an explicit opt-out", () => {
      expect(store().get().liveCaptions).toBe(true);

      store().update({ liveCaptions: false });
      expect(store().get().liveCaptions).toBe(false);
      expect(store().get()).toEqual({ ...DEFAULTS, liveCaptions: false });
    });

    it("reads a non-boolean value as the on default and an explicit false as off", () => {
      writeFileSync(filePath, JSON.stringify({ liveCaptions: "yes" }));
      expect(store().get().liveCaptions).toBe(true);

      writeFileSync(filePath, JSON.stringify({ liveCaptions: false }));
      expect(store().get().liveCaptions).toBe(false);
    });
  });

  describe("speaker diarization", () => {
    it("defaults to enabled, and only an explicit false turns it off", () => {
      expect(store().get().speakerDiarizationEnabled).toBe(true);

      store().update({ speakerDiarizationEnabled: false });
      expect(store().get().speakerDiarizationEnabled).toBe(false);

      writeFileSync(filePath, JSON.stringify({ speakerDiarizationEnabled: "no" }));
      expect(store().get().speakerDiarizationEnabled).toBe(true);
    });

    it("reads a missing stored value as enabled", () => {
      writeFileSync(filePath, JSON.stringify({ locale: "en" }));
      expect(store().get().speakerDiarizationEnabled).toBe(true);
    });
  });

  describe("the one-time call-audio prompts", () => {
    it("default to unseen, so an updated install still meets the call-audio question once", () => {
      writeFileSync(filePath, JSON.stringify({ hasCompletedOnboarding: true, setupVersion: 1 }));

      expect(store().get()).toMatchObject({
        saveCallAudio: false,
        callAudioPromptSeen: false,
        callAudioFirstStartNoteSeen: false,
      });
    });

    it("read anything but an explicit true as unseen", () => {
      writeFileSync(
        filePath,
        JSON.stringify({ callAudioPromptSeen: "yes", callAudioFirstStartNoteSeen: 1 }),
      );

      expect(store().get().callAudioPromptSeen).toBe(false);
      expect(store().get().callAudioFirstStartNoteSeen).toBe(false);
    });

    it("persist once answered and reload in a new instance", () => {
      store().update({ callAudioPromptSeen: true, callAudioFirstStartNoteSeen: true });

      expect(store().get().callAudioPromptSeen).toBe(true);
      expect(store().get().callAudioFirstStartNoteSeen).toBe(true);
    });
  });
});

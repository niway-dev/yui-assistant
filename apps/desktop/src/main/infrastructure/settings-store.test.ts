import { mkdtempSync, readFileSync, renameSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  catalogEntry,
  DEFAULT_LLM_MODEL_ID,
  LLM_CATALOG,
  llmCatalogEntry,
  WHISPER_CATALOG,
  type ShortcutSettings,
} from "@shared/types";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_WHISPER_MODEL_ID } from "../transcription/runtime-locator";
import { SettingsStore } from "./settings-store";

// A module-level partial mock, not `vi.spyOn` directly on the import — this
// module's ESM namespace is read-only, so `vi.spyOn(fs, "writeFileSync")`
// throws "Module namespace is not configurable". Wrapping the real
// implementations in `vi.fn(...)` keeps every test's actual disk I/O
// working while making `writeFileSync`/`renameSync` assertable call spies.
vi.mock("node:fs", async (importOriginal) => {
  const actual = await importOriginal<typeof import("node:fs")>();
  return {
    ...actual,
    writeFileSync: vi.fn(actual.writeFileSync),
    renameSync: vi.fn(actual.renameSync),
  };
});

/** Matches any `crypto.randomUUID()`-shaped value — used both as an asymmetric matcher for the ever-changing minted `deviceId` and to assert on a repaired one directly. */
const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/** Some other catalog entry, so the "persists a selection" test does not hardcode which one — it only needs to differ from the default. */
const OTHER_MODEL_ID = WHISPER_CATALOG.models.find((m) => m.id !== DEFAULT_WHISPER_MODEL_ID)!.id;

/** Same idea, for the LLM catalog — it must have at least two entries for this to be meaningful. */
const OTHER_LLM_MODEL_ID = LLM_CATALOG.models.find((m) => m.id !== DEFAULT_LLM_MODEL_ID)!.id;

const DEFAULT_SHORTCUTS: ShortcutSettings = {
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
    transcriptionMode: "local-whisper",
    reasoningMode: "gemini",
    transcriptionModelId: DEFAULT_WHISPER_MODEL_ID,
    localReasoningModelId: DEFAULT_LLM_MODEL_ID,
    recapReasoningMode: "local-llama",
    telemetryEnabled: false,
    // A fresh, unpredictable UUID every construction — an asymmetric matcher
    // rather than a fixed value, since `toEqual(DEFAULTS)` below is reused
    // across many tests, each minting its own id.
    deviceId: expect.stringMatching(UUID_V4),
  };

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
    settings.shortcuts.moveWidgetUp = "Control+Up";

    expect(s.get().theme).toBe("system");
    expect(s.get().shortcuts.moveWidgetUp).toBe("Alt+Up");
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
          shortcuts: { ...DEFAULT_SHORTCUTS, moveWidgetUp: 12345, gatherWindows: "" },
        }),
      );

      expect(store().get().shortcuts).toEqual({
        ...DEFAULT_SHORTCUTS,
        moveWidgetUp: DEFAULT_SHORTCUTS.moveWidgetUp,
        gatherWindows: DEFAULT_SHORTCUTS.gatherWindows,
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

  describe("transcriptionModelId", () => {
    it("persists a catalog selection and reloads it in a new instance", () => {
      store().update({ transcriptionModelId: OTHER_MODEL_ID });

      expect(store().get().transcriptionModelId).toBe(OTHER_MODEL_ID);
    });

    it("defaults to the app's default model id when the field is missing", () => {
      expect(store().get().transcriptionModelId).toBe(DEFAULT_WHISPER_MODEL_ID);
    });

    it("falls back to the default when the persisted id is not a catalog entry", () => {
      const bogusId = "not-a-real-model";
      expect(catalogEntry(bogusId)).toBeNull();
      writeFileSync(filePath, JSON.stringify({ transcriptionModelId: bogusId }));

      expect(store().get().transcriptionModelId).toBe(DEFAULT_WHISPER_MODEL_ID);
    });

    it("falls back to the default when the field is not a string", () => {
      writeFileSync(filePath, JSON.stringify({ transcriptionModelId: 42 }));

      expect(store().get().transcriptionModelId).toBe(DEFAULT_WHISPER_MODEL_ID);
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
      store().update({ recapReasoningMode: "gemini" });

      expect(store().get().recapReasoningMode).toBe("gemini");
    });
  });

  describe("telemetryEnabled", () => {
    it("defaults to false, so telemetry is off until the person opts in", () => {
      expect(store().get().telemetryEnabled).toBe(false);
    });

    it("persists a selection and reloads it in a new instance", () => {
      store().update({ telemetryEnabled: true });

      expect(store().get().telemetryEnabled).toBe(true);
    });

    it("falls back to false when the persisted value is not a boolean", () => {
      writeFileSync(filePath, JSON.stringify({ telemetryEnabled: "yes" }));

      expect(store().get().telemetryEnabled).toBe(false);
    });
  });

  describe("deviceId", () => {
    it("mints a deviceId on first launch and persists it, so a second store reads the same id", () => {
      const file = filePath;
      const first = new SettingsStore(file, DEFAULT_SHORTCUTS).get().deviceId;
      expect(first).toMatch(UUID_V4);
      expect(JSON.parse(readFileSync(file, "utf8")).deviceId).toBe(first);
      expect(new SettingsStore(file, DEFAULT_SHORTCUTS).get().deviceId).toBe(first);
    });

    it("replaces a malformed stored deviceId and keeps a valid one untouched", () => {
      const file = filePath;
      writeFileSync(file, JSON.stringify({ deviceId: "not-a-uuid" }));
      const repaired = new SettingsStore(file, DEFAULT_SHORTCUTS).get().deviceId;
      expect(repaired).toMatch(UUID_V4);
      const mtime = statSync(file).mtimeMs;

      // The mtime check below is the behavioural assertion, but filesystem
      // mtime resolution can be as coarse as a whole second — a rewrite
      // landing in the same tick would pass undetected. Asserting on the
      // actual write calls (see the `vi.mock("node:fs", ...)` above) proves
      // the "no rewrite" claim directly, regardless of clock resolution.
      vi.mocked(writeFileSync).mockClear();
      vi.mocked(renameSync).mockClear();
      expect(new SettingsStore(file, DEFAULT_SHORTCUTS).get().deviceId).toBe(repaired);
      expect(writeFileSync).not.toHaveBeenCalled();
      expect(renameSync).not.toHaveBeenCalled();

      expect(statSync(file).mtimeMs).toBe(mtime); // a valid id causes no rewrite
    });

    it("defaults telemetryEnabled to false and never lets update change deviceId", () => {
      const store = new SettingsStore(filePath, DEFAULT_SHORTCUTS);
      expect(store.get().telemetryEnabled).toBe(false);
      const id = store.get().deviceId;
      store.update({ deviceId: "00000000-0000-4000-8000-000000000000" } as never);
      expect(store.get().deviceId).toBe(id);
    });

    it("never lets a failed persist-on-mint stop construction, or the run using an in-memory id", () => {
      // Occupy the path a directory would need with a plain file, so the
      // constructor's write-on-mint fails with ENOTDIR — simulating a full
      // or read-only disk without relying on real filesystem permissions.
      const root = mkdtempSync(join(tmpdir(), "desktop-settings-blocked-"));
      const blockedDir = join(root, "blocked");
      writeFileSync(blockedDir, "occupies the path a directory would need");
      const file = join(blockedDir, "settings.json");

      let store: SettingsStore | undefined;
      expect(() => {
        store = new SettingsStore(file, DEFAULT_SHORTCUTS);
      }).not.toThrow();
      expect(store!.get().deviceId).toMatch(UUID_V4);
      // Nothing was actually written — the blocked path is still a file.
      expect(statSync(blockedDir).isFile()).toBe(true);
    });
  });
});

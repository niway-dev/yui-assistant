import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { DEFAULT_LOCALE, normalizeLocale } from "@invisible-assistant/i18n";
import {
  catalogEntry,
  DEFAULT_LLM_MODEL_ID,
  DEFAULT_REASONING_MODE,
  DEFAULT_TRANSCRIPTION_MODE,
  isAudioMode,
  isReasoningMode,
  isThemePreference,
  isTranscriptionMode,
  llmCatalogEntry,
  SHORTCUT_ACTIONS,
  type AppSettings,
  type ShortcutSettings,
} from "@shared/types";
import { DEFAULT_WHISPER_MODEL_ID } from "../transcription/runtime-locator";

/** Same shape `crypto.randomUUID()` produces — a version-4 UUID. */
const DEVICE_ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function isDeviceId(value: unknown): value is string {
  return typeof value === "string" && DEVICE_ID_PATTERN.test(value);
}

/**
 * The app's persisted preferences, as a small JSON file.
 *
 * Takes the file path instead of calling `app.getPath("userData")` itself, so
 * the store stays free of Electron and can be unit-tested against a temp
 * directory. Also takes the platform-resolved default shortcuts as an
 * explicit dependency, for the same reason: this file must not read
 * `process.platform` itself (`resolveDefaultShortcuts`,
 * `src/main/shortcuts/default-shortcuts.ts`, is the one place that does,
 * and `bootstrap()` is the one place that calls it with a real platform) —
 * and a test exercising "a corrupted accelerator falls back to its default"
 * should control exactly what that default is, not depend on the platform
 * the test happens to run on.
 */
export class SettingsStore {
  private cache: AppSettings;
  private readonly defaults: AppSettings;

  constructor(
    private readonly filePath: string,
    defaultShortcuts: ShortcutSettings,
  ) {
    this.defaults = {
      locale: DEFAULT_LOCALE,
      theme: "system",
      shortcuts: defaultShortcuts,
      audioMode: "both",
      captureDisplayId: null,
      hasCompletedOnboarding: false,
      transcriptionMode: DEFAULT_TRANSCRIPTION_MODE,
      reasoningMode: DEFAULT_REASONING_MODE,
      transcriptionModelId: DEFAULT_WHISPER_MODEL_ID,
      localReasoningModelId: DEFAULT_LLM_MODEL_ID,
      recapReasoningMode: "local-llama",
      telemetryEnabled: false,
      // Only ever used as the sanitize() fallback for a missing/malformed
      // stored deviceId (see below) — never as a value every store shares.
      deviceId: randomUUID(),
    };
    const { settings, deviceIdNeedsPersisting } = this.load();
    this.cache = settings;
    // The trap this exists to avoid: a fresh install's minted deviceId (or a
    // repaired malformed one) only lives in `this.cache` until it is written
    // once, right here. Skipping this write would mean a second launch mints
    // a *different* id — silently changing "the installation" on every run
    // until some unrelated `update()` happened to persist it. A valid
    // stored id is never rewritten (`deviceIdNeedsPersisting` is false), so
    // this constructor causes no extra disk write in the common case.
    if (deviceIdNeedsPersisting) {
      try {
        this.write(this.cache);
      } catch {
        // A full or read-only disk must not stop the app from launching over
        // an optional telemetry id — `SettingsStore` is built during boot,
        // before logging exists, so this failure has nowhere to go but
        // silent. The minted/repaired id still works for this run from
        // `this.cache`; it simply isn't durable yet. The next launch's
        // constructor will see the same missing/malformed id on disk and try
        // this write again — `update()`'s own write failures are unrelated
        // and still propagate, unlike this one.
      }
    }
  }

  get(): AppSettings {
    return { ...this.cache, shortcuts: { ...this.cache.shortcuts } };
  }

  update(patch: Partial<AppSettings>): AppSettings {
    // `deviceId` must never change through `update()`, even if a caller
    // smuggles one in through a cast (it is not part of `Partial<AppSettings>`
    // patches the renderer can send — see `SETTINGS_PATCH_FIELDS` — but this
    // is the last line of defense against a call built by hand). Dropping it
    // from the patch, rather than trusting `sanitize()`'s format check alone,
    // matters because a *syntactically valid* UUID passed in a patch would
    // otherwise sail through that check and silently replace the real id.
    const { deviceId: _ignoredDeviceId, ...safePatch } = patch;
    this.cache = sanitize({ ...this.cache, ...safePatch }, this.defaults);
    this.write(this.cache);
    return this.get();
  }

  /**
   * Reads and sanitises the persisted file (or falls back to defaults), and
   * reports whether `deviceId` specifically was missing or malformed on
   * disk — the one signal the constructor needs to decide whether to write
   * once after construction.
   */
  private load(): { settings: AppSettings; deviceIdNeedsPersisting: boolean } {
    if (!existsSync(this.filePath)) {
      return {
        settings: { ...this.defaults, shortcuts: { ...this.defaults.shortcuts } },
        deviceIdNeedsPersisting: true,
      };
    }
    try {
      const raw = JSON.parse(readFileSync(this.filePath, "utf8"));
      const settings = sanitize(raw, this.defaults);
      const rawValue = (typeof raw === "object" && raw !== null ? raw : {}) as Record<
        string,
        unknown
      >;
      return { settings, deviceIdNeedsPersisting: !isDeviceId(rawValue.deviceId) };
    } catch {
      // A corrupt or hand-edited file must not stop the app from launching;
      // fall back to defaults and let this write heal it.
      return {
        settings: { ...this.defaults, shortcuts: { ...this.defaults.shortcuts } },
        deviceIdNeedsPersisting: true,
      };
    }
  }

  private write(settings: AppSettings): void {
    mkdirSync(dirname(this.filePath), { recursive: true });
    // Write-then-rename: a crash mid-write leaves the previous file intact
    // rather than a truncated one.
    const tmp = `${this.filePath}.tmp`;
    writeFileSync(tmp, `${JSON.stringify(settings, null, 2)}\n`, "utf8");
    renameSync(tmp, this.filePath);
  }
}

/** Coerce unknown persisted data into valid settings, falling back per field. */
function sanitize(raw: unknown, defaults: AppSettings): AppSettings {
  const value = (typeof raw === "object" && raw !== null ? raw : {}) as Record<string, unknown>;
  return {
    locale: normalizeLocale(typeof value.locale === "string" ? value.locale : null),
    theme: isThemePreference(value.theme) ? value.theme : defaults.theme,
    shortcuts: sanitizeShortcuts(value.shortcuts, defaults.shortcuts),
    audioMode: isAudioMode(value.audioMode) ? value.audioMode : defaults.audioMode,
    captureDisplayId:
      typeof value.captureDisplayId === "string" && value.captureDisplayId.trim().length > 0
        ? value.captureDisplayId
        : null,
    hasCompletedOnboarding:
      typeof value.hasCompletedOnboarding === "boolean"
        ? value.hasCompletedOnboarding
        : defaults.hasCompletedOnboarding,
    transcriptionMode: isTranscriptionMode(value.transcriptionMode)
      ? value.transcriptionMode
      : defaults.transcriptionMode,
    reasoningMode: isReasoningMode(value.reasoningMode)
      ? value.reasoningMode
      : defaults.reasoningMode,
    // Validated against the catalog, not a closed enum: a stored id that is
    // not a `catalogEntry` falls back rather than reaching a path built from
    // an id nothing on disk can ever match.
    transcriptionModelId:
      typeof value.transcriptionModelId === "string" &&
      catalogEntry(value.transcriptionModelId) !== null
        ? value.transcriptionModelId
        : defaults.transcriptionModelId,
    // Same rule as transcriptionModelId above, against the LLM catalog
    // instead: a stored id that is not an `llmCatalogEntry` (verified or
    // not — see that field's own doc comment) falls back rather than
    // reaching `resolveLocalModelId` with something nothing on disk can
    // ever match.
    localReasoningModelId:
      typeof value.localReasoningModelId === "string" &&
      llmCatalogEntry(value.localReasoningModelId) !== null
        ? value.localReasoningModelId
        : defaults.localReasoningModelId,
    // Same rule as reasoningMode above, mirrored for the recap engine.
    recapReasoningMode: isReasoningMode(value.recapReasoningMode)
      ? value.recapReasoningMode
      : defaults.recapReasoningMode,
    telemetryEnabled:
      typeof value.telemetryEnabled === "boolean"
        ? value.telemetryEnabled
        : defaults.telemetryEnabled,
    // A stored value is kept only when it is itself a well-formed UUID —
    // `defaults.deviceId` (a fresh `randomUUID()`) is the fallback for a
    // missing or malformed one. This function never decides whether to
    // persist that fallback; `SettingsStore.load()` does, once, right after
    // construction.
    deviceId: isDeviceId(value.deviceId) ? value.deviceId : defaults.deviceId,
  };
}

/**
 * Falls back per action, not as a whole object: a single hand-edited or
 * corrupted accelerator must not discard every other, still-valid binding.
 * This intentionally does not validate that a string is a *registrable*
 * Electron accelerator (there is no small closed set to check against, the
 * way `isThemePreference`/`isLocale` can) — `global-shortcuts.ts`'s own
 * `tryRegister` already captures that failure per action in its status map.
 * This layer's job is narrower: a corrupted value must not crash the app or
 * silently become `undefined`/a non-string in `Record<ShortcutAction, string>`.
 */
function sanitizeShortcuts(raw: unknown, defaults: ShortcutSettings): ShortcutSettings {
  const value = (typeof raw === "object" && raw !== null ? raw : {}) as Record<string, unknown>;
  const result = {} as Record<string, string>;
  for (const action of SHORTCUT_ACTIONS) {
    const candidate = value[action];
    result[action] =
      typeof candidate === "string" && candidate.trim().length > 0 ? candidate : defaults[action];
  }
  return result as ShortcutSettings;
}

import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { DEFAULT_LOCALE, normalizeLocale } from "@invisible-assistant/i18n";
import {
  DEFAULT_LLM_MODEL_ID,
  DEFAULT_REASONING_MODE,
  DEFAULT_TRANSCRIPTION_MODE,
  isAliasDeviceId,
  isAudioMode,
  isSetupVersion,
  isThemePreference,
  migrateReasoningMode,
  migrateTranscriptionMode,
  llmCatalogEntry,
  RETIRED_DEFAULT_SHORTCUTS,
  SHORTCUT_ACTIONS,
  type AppSettings,
  type ShortcutSettings,
} from "@shared/types";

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
      setupVersion: 0,
      transcriptionMode: DEFAULT_TRANSCRIPTION_MODE,
      reasoningMode: DEFAULT_REASONING_MODE,
      localReasoningModelId: DEFAULT_LLM_MODEL_ID,
      recapReasoningMode: "local-llama",
      microphoneDeviceId: null,
    };
    this.cache = this.read();
  }

  get(): AppSettings {
    return { ...this.cache, shortcuts: { ...this.cache.shortcuts } };
  }

  update(patch: Partial<AppSettings>): AppSettings {
    this.cache = sanitize({ ...this.cache, ...patch }, this.defaults);
    this.write(this.cache);
    return this.get();
  }

  private read(): AppSettings {
    if (!existsSync(this.filePath))
      return { ...this.defaults, shortcuts: { ...this.defaults.shortcuts } };
    try {
      return sanitize(JSON.parse(readFileSync(this.filePath, "utf8")), this.defaults);
    } catch {
      // A corrupt or hand-edited file must not stop the app from launching;
      // fall back to defaults and let the next write heal it.
      return { ...this.defaults, shortcuts: { ...this.defaults.shortcuts } };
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
    // Never derived from `hasCompletedOnboarding`: a file written before the
    // guided setup existed has no `setupVersion`, and its owner has not set
    // up transcription or answers just because they once saw the permission
    // screens — so it reads as `0`, not as done.
    setupVersion: isSetupVersion(value.setupVersion) ? value.setupVersion : defaults.setupVersion,
    // `migrateTranscriptionMode`, not `isTranscriptionMode`, so a stored
    // `local-whisper` becomes the engine that replaced it instead of falling
    // back to the default by accident (ADR-0025). The two happen to agree
    // today — the default *is* the only local engine — and would stop agreeing
    // the moment another mode is added, which is exactly when a silent
    // fallback would start losing a person's choice.
    transcriptionMode: migrateTranscriptionMode(value.transcriptionMode).mode,
    // Cloud answers are "Coming soon" (ADR-0068): a cloud mode stored before
    // then is read back as `local-llama`, the only engine a call can use now,
    // instead of leaving the app pointed at a provider every Ask would refuse.
    // The next write stores the local value, so this runs once per file.
    reasoningMode: migrateReasoningMode(value.reasoningMode, defaults.reasoningMode).mode,
    // Validated against the catalog, not a closed enum: a stored id that is
    // not an `llmCatalogEntry` falls back rather than reaching a path built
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
    recapReasoningMode: migrateReasoningMode(value.recapReasoningMode, defaults.recapReasoningMode)
      .mode,
    // A concrete device id or nothing; an alias would follow the OS default.
    microphoneDeviceId:
      typeof value.microphoneDeviceId === "string" && !isAliasDeviceId(value.microphoneDeviceId)
        ? value.microphoneDeviceId
        : defaults.microphoneDeviceId,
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
 * It also upgrades a stored value equal to a retired default
 * (`RETIRED_DEFAULT_SHORTCUTS`) to the current one, since the file stores
 * defaults and rebinds alike.
 */
function sanitizeShortcuts(raw: unknown, defaults: ShortcutSettings): ShortcutSettings {
  const value = (typeof raw === "object" && raw !== null ? raw : {}) as Record<string, unknown>;
  const result = {} as Record<string, string>;
  for (const action of SHORTCUT_ACTIONS) {
    const candidate = value[action];
    result[action] =
      typeof candidate === "string" &&
      candidate.trim().length > 0 &&
      candidate !== RETIRED_DEFAULT_SHORTCUTS[action]
        ? candidate
        : defaults[action];
  }
  return result as ShortcutSettings;
}

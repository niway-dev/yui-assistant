import { BrowserWindow, ipcMain, nativeTheme } from "electron";
import { isLocale } from "@invisible-assistant/i18n";
import {
  catalogEntry,
  IPC_CHANNELS,
  isAudioMode,
  isReasoningMode,
  isThemePreference,
  isTranscriptionMode,
  type AppSettings,
} from "@shared/types";
import type { SettingsStore } from "../infrastructure/settings-store";

export interface SettingsIpc {
  /**
   * Persist a change, push it to the OS and to every window, and notify the
   * caller. Use it for changes made outside the renderer (e.g. the tray menu).
   */
  apply: (patch: Partial<AppSettings>) => AppSettings;
}

/**
 * Wires the settings store to the renderer. Every path — renderer or tray —
 * funnels through `apply`, so the persisted file, `nativeTheme`, the tray menu
 * and every open window can never disagree.
 */
export function registerSettingsIpc(
  store: SettingsStore,
  options: { onChanged?: (settings: AppSettings) => void } = {},
): SettingsIpc {
  const apply = (patch: Partial<AppSettings>): AppSettings => {
    const settings = store.update(patch);

    // Electron owns the native chrome (title bar, menus, scrollbars), so the
    // preference has to reach nativeTheme too — not just the renderer's CSS.
    nativeTheme.themeSource = settings.theme;

    for (const window of BrowserWindow.getAllWindows()) {
      window.webContents.send(IPC_CHANNELS.settingsChanged, settings);
    }
    options.onChanged?.(settings);

    return settings;
  };

  ipcMain.handle(IPC_CHANNELS.settingsGet, () => store.get());

  ipcMain.handle(IPC_CHANNELS.settingsUpdate, (_event, patch: unknown) => apply(validate(patch)));

  // Reflect the persisted preference before any window is shown.
  nativeTheme.themeSource = store.get().theme;

  return { apply };
}

/**
 * Trust nothing from the renderer, even though we wrote it: validate every
 * field a patch claims to set rather than casting it wholesale.
 */
function validate(patch: unknown): Partial<AppSettings> {
  if (typeof patch !== "object" || patch === null) {
    throw new Error("Settings patch must be an object");
  }
  const {
    locale,
    theme,
    audioMode,
    captureDisplayId,
    hasCompletedOnboarding,
    transcriptionMode,
    reasoningMode,
    transcriptionModelId,
  } = patch as Record<string, unknown>;
  const result: Partial<AppSettings> = {};
  if (locale !== undefined) {
    if (!isLocale(locale)) throw new Error(`Unsupported locale: ${String(locale)}`);
    result.locale = locale;
  }
  if (theme !== undefined) {
    if (!isThemePreference(theme)) throw new Error(`Unsupported theme: ${String(theme)}`);
    result.theme = theme;
  }
  if (audioMode !== undefined) {
    if (!isAudioMode(audioMode)) throw new Error(`Unsupported audio mode: ${String(audioMode)}`);
    result.audioMode = audioMode;
  }
  if (captureDisplayId !== undefined) {
    if (captureDisplayId !== null && typeof captureDisplayId !== "string") {
      throw new Error("captureDisplayId must be a string or null");
    }
    result.captureDisplayId = captureDisplayId;
  }
  if (hasCompletedOnboarding !== undefined) {
    if (typeof hasCompletedOnboarding !== "boolean") {
      throw new Error("hasCompletedOnboarding must be a boolean");
    }
    result.hasCompletedOnboarding = hasCompletedOnboarding;
  }
  if (transcriptionMode !== undefined) {
    if (!isTranscriptionMode(transcriptionMode)) {
      throw new Error(`Unsupported transcription mode: ${String(transcriptionMode)}`);
    }
    result.transcriptionMode = transcriptionMode;
  }
  if (reasoningMode !== undefined) {
    if (!isReasoningMode(reasoningMode)) {
      throw new Error(`Unsupported reasoning mode: ${String(reasoningMode)}`);
    }
    result.reasoningMode = reasoningMode;
  }
  if (transcriptionModelId !== undefined) {
    if (typeof transcriptionModelId !== "string" || catalogEntry(transcriptionModelId) === null) {
      throw new Error(`Unknown transcription model id: ${String(transcriptionModelId)}`);
    }
    result.transcriptionModelId = transcriptionModelId;
  }
  return result;
}

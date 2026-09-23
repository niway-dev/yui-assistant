import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import type { Locale } from "@invisible-assistant/i18n";
import type {
  AppSettings,
  AudioMode,
  ReasoningMode,
  ThemePreference,
  TranscriptionMode,
} from "@shared/types";

interface SettingsContextValue {
  settings: AppSettings;
  setLocale: (locale: Locale) => Promise<void>;
  setTheme: (theme: ThemePreference) => Promise<void>;
  setAudioMode: (audioMode: AudioMode) => Promise<void>;
  setCaptureDisplayId: (captureDisplayId: string | null) => Promise<void>;
  setHasCompletedOnboarding: (hasCompletedOnboarding: boolean) => Promise<void>;
  setTranscriptionMode: (transcriptionMode: TranscriptionMode) => Promise<void>;
  /** Engine and model as one write — see the implementation's own comment. */
  setTranscription: (
    transcriptionMode: TranscriptionMode,
    transcriptionModelId?: string,
  ) => Promise<void>;
  setReasoningMode: (reasoningMode: ReasoningMode) => Promise<void>;
  setTranscriptionModelId: (transcriptionModelId: string) => Promise<void>;
  setLocalReasoningModelId: (localReasoningModelId: string) => Promise<void>;
  setRecapReasoningMode: (recapReasoningMode: ReasoningMode) => Promise<void>;
}

const SettingsContext = createContext<SettingsContextValue | null>(null);

/**
 * Mirrors the main process's settings in the renderer.
 *
 * The main process stays the single source of truth — every setter round-trips
 * through IPC and the state is replaced with whatever comes back, so a change
 * made in the tray and one made here converge on the same value.
 */
export function SettingsProvider({
  initialSettings,
  children,
}: {
  initialSettings: AppSettings;
  children: ReactNode;
}) {
  const [settings, setSettings] = useState<AppSettings>(initialSettings);

  useEffect(() => window.api.settings.onChanged(setSettings), []);

  const setLocale = useCallback(async (locale: Locale) => {
    setSettings(await window.api.settings.update({ locale }));
  }, []);

  const setTheme = useCallback(async (theme: ThemePreference) => {
    setSettings(await window.api.settings.update({ theme }));
  }, []);

  const setAudioMode = useCallback(async (audioMode: AudioMode) => {
    setSettings(await window.api.settings.update({ audioMode }));
  }, []);

  const setCaptureDisplayId = useCallback(async (captureDisplayId: string | null) => {
    setSettings(await window.api.settings.update({ captureDisplayId }));
  }, []);

  const setHasCompletedOnboarding = useCallback(async (hasCompletedOnboarding: boolean) => {
    setSettings(await window.api.settings.update({ hasCompletedOnboarding }));
  }, []);

  const setTranscriptionMode = useCallback(async (transcriptionMode: TranscriptionMode) => {
    setSettings(await window.api.settings.update({ transcriptionMode }));
  }, []);

  /**
   * Engine and model in one write (ADR-0017). Two separate updates would
   * leave the store, for one render, claiming an engine paired with a model
   * that belongs to the other one.
   */
  const setTranscription = useCallback(
    async (transcriptionMode: TranscriptionMode, transcriptionModelId?: string) => {
      setSettings(
        await window.api.settings.update({
          transcriptionMode,
          ...(transcriptionModelId === undefined ? {} : { transcriptionModelId }),
        }),
      );
    },
    [],
  );

  const setReasoningMode = useCallback(async (reasoningMode: ReasoningMode) => {
    setSettings(await window.api.settings.update({ reasoningMode }));
  }, []);

  const setTranscriptionModelId = useCallback(async (transcriptionModelId: string) => {
    setSettings(await window.api.settings.update({ transcriptionModelId }));
  }, []);

  const setLocalReasoningModelId = useCallback(async (localReasoningModelId: string) => {
    setSettings(await window.api.settings.update({ localReasoningModelId }));
  }, []);

  const setRecapReasoningMode = useCallback(async (recapReasoningMode: ReasoningMode) => {
    setSettings(await window.api.settings.update({ recapReasoningMode }));
  }, []);

  const value = useMemo(
    () => ({
      settings,
      setLocale,
      setTheme,
      setAudioMode,
      setCaptureDisplayId,
      setHasCompletedOnboarding,
      setTranscriptionMode,
      setTranscription,
      setReasoningMode,
      setTranscriptionModelId,
      setLocalReasoningModelId,
      setRecapReasoningMode,
    }),
    [
      settings,
      setLocale,
      setTheme,
      setAudioMode,
      setCaptureDisplayId,
      setHasCompletedOnboarding,
      setTranscriptionMode,
      setTranscription,
      setReasoningMode,
      setTranscriptionModelId,
      setLocalReasoningModelId,
      setRecapReasoningMode,
    ],
  );

  return <SettingsContext.Provider value={value}>{children}</SettingsContext.Provider>;
}

export function useSettings(): SettingsContextValue {
  const ctx = useContext(SettingsContext);
  if (!ctx) throw new Error("useSettings must be used within <SettingsProvider>");
  return ctx;
}

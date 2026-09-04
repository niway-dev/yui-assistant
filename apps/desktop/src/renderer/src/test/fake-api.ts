import type { AppSettings, DesktopApi } from "@shared/types";

/**
 * An in-memory stand-in for the preload bridge.
 *
 * The renderer's only dependency is `window.api`, so faking that one object is
 * enough to test every screen without Electron or IPC.
 */
export function installFakeApi(
  initial: {
    settings?: Partial<AppSettings>;
    version?: string;
    captureVisible?: boolean;
  } = {},
): { settings: AppSettings; captureVisible: boolean } {
  const state = {
    settings: { locale: "en", theme: "system", ...initial.settings } as AppSettings,
    captureVisible: initial.captureVisible ?? false,
  };
  const listeners = new Set<(settings: AppSettings) => void>();
  const captureVisibleListeners = new Set<(visible: boolean) => void>();

  const api: DesktopApi = {
    app: {
      getVersion: async () => initial.version ?? "0.1.0",
    },
    settings: {
      get: async () => state.settings,
      update: async (patch: Partial<AppSettings>) => {
        state.settings = { ...state.settings, ...patch };
        for (const listener of listeners) listener(state.settings);
        return state.settings;
      },
      onChanged: (listener) => {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
    },
    overlay: {
      getCaptureVisible: async () => state.captureVisible,
      setCaptureVisible: async (visible: boolean) => {
        state.captureVisible = visible;
        for (const listener of captureVisibleListeners) listener(state.captureVisible);
        return state.captureVisible;
      },
      onCaptureVisibleChanged: (listener) => {
        captureVisibleListeners.add(listener);
        return () => captureVisibleListeners.delete(listener);
      },
    },
  };

  window.api = api;
  return state;
}

import {
  SHORTCUT_DEFINITIONS,
  type AppSettings,
  type CaptureDisplayOption,
  type DesktopApi,
  type PermissionStatus,
  type ShortcutAction,
  type ShortcutSettings,
  type SystemAudioStrategy,
} from "@shared/types";

/** A plausible default binding set for tests — any fixed accelerator per action works; nothing here reads a real platform. */
const DEFAULT_SHORTCUTS: ShortcutSettings = Object.fromEntries(
  SHORTCUT_DEFINITIONS.map((definition) => [definition.action, definition.macAccelerator]),
) as ShortcutSettings;

const DEFAULT_STATUS: Record<ShortcutAction, boolean> = Object.fromEntries(
  SHORTCUT_DEFINITIONS.map((definition) => [definition.action, true]),
) as Record<ShortcutAction, boolean>;

/**
 * An in-memory stand-in for the preload bridge.
 *
 * The renderer's only dependency is `window.api`, so faking that one object is
 * enough to test every screen without Electron or IPC.
 */
const DEFAULT_PERMISSION_STATUS: PermissionStatus = { microphone: "granted", screen: "granted" };

const DEFAULT_DISPLAYS: CaptureDisplayOption[] = [
  { id: "1", label: "Display 1 (1920×1080)", isPrimary: true, width: 1920, height: 1080 },
];

export function installFakeApi(
  initial: {
    settings?: Partial<AppSettings>;
    version?: string;
    captureVisible?: boolean;
    clickThrough?: boolean;
    shortcuts?: Partial<ShortcutSettings>;
    shortcutStatus?: Partial<Record<ShortcutAction, boolean>>;
    permissionStatus?: Partial<PermissionStatus>;
    systemAudioStrategy?: SystemAudioStrategy;
    displays?: CaptureDisplayOption[];
    screenSource?: { id: string; name: string; displayId: string } | null;
  } = {},
): {
  settings: AppSettings;
  captureVisible: boolean;
  clickThrough: boolean;
  shortcuts: ShortcutSettings;
  shortcutStatus: Record<ShortcutAction, boolean>;
  /** Call counts for the suspend/resume round trip — the recorder must call resume() exactly once per attempt, success or not. */
  suspendCalls: number;
  resumeCalls: number;
  permissionStatus: PermissionStatus;
  /** Call counts per kind — tests pin that "Grant" always does something visible, exactly once per click. */
  requestCalls: Record<string, number>;
  openSettingsCalls: Record<string, number>;
} {
  const state = {
    settings: {
      locale: "en",
      theme: "system",
      shortcuts: DEFAULT_SHORTCUTS,
      audioMode: "both",
      captureDisplayId: null,
      hasCompletedOnboarding: true,
      ...initial.settings,
    } as AppSettings,
    captureVisible: initial.captureVisible ?? false,
    clickThrough: initial.clickThrough ?? false,
    shortcuts: { ...DEFAULT_SHORTCUTS, ...initial.shortcuts },
    shortcutStatus: { ...DEFAULT_STATUS, ...initial.shortcutStatus },
    suspendCalls: 0,
    resumeCalls: 0,
    permissionStatus: { ...DEFAULT_PERMISSION_STATUS, ...initial.permissionStatus },
    requestCalls: { microphone: 0, screen: 0 } as Record<string, number>,
    openSettingsCalls: { microphone: 0, screen: 0 } as Record<string, number>,
  };
  const listeners = new Set<(settings: AppSettings) => void>();
  const captureVisibleListeners = new Set<(visible: boolean) => void>();
  const clickThroughListeners = new Set<(enabled: boolean) => void>();
  const shortcutsListeners = new Set<(shortcuts: ShortcutSettings) => void>();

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
      getClickThrough: async () => state.clickThrough,
      setClickThrough: async (enabled: boolean) => {
        state.clickThrough = enabled;
        for (const listener of clickThroughListeners) listener(state.clickThrough);
        return state.clickThrough;
      },
      onClickThroughChanged: (listener) => {
        clickThroughListeners.add(listener);
        return () => clickThroughListeners.delete(listener);
      },
    },
    shortcuts: {
      get: async () => state.shortcuts,
      update: async (action: ShortcutAction, accelerator: string) => {
        state.shortcuts = { ...state.shortcuts, [action]: accelerator };
        state.shortcutStatus = { ...state.shortcutStatus, [action]: true };
        for (const listener of shortcutsListeners) listener(state.shortcuts);
        return state.shortcuts;
      },
      getStatus: async () => state.shortcutStatus,
      suspend: async () => {
        state.suspendCalls += 1;
      },
      resume: async () => {
        state.resumeCalls += 1;
      },
      onChanged: (listener) => {
        shortcutsListeners.add(listener);
        return () => shortcutsListeners.delete(listener);
      },
    },
    permissions: {
      check: async () => state.permissionStatus,
      // A real request may or may not change anything — the fake never
      // silently grants on the caller's behalf. Tests that want to exercise
      // "the user granted it" set `initial.permissionStatus` (or mutate
      // `state.permissionStatus` between calls) themselves, and this always
      // returns whatever is current, exactly like the real IPC contract's
      // "always the re-read state" guarantee.
      request: async (kind) => {
        state.requestCalls[kind] = (state.requestCalls[kind] ?? 0) + 1;
        return state.permissionStatus;
      },
      openSystemSettings: async (kind) => {
        state.openSettingsCalls[kind] = (state.openSettingsCalls[kind] ?? 0) + 1;
      },
    },
    capture: {
      listDisplays: async () => initial.displays ?? DEFAULT_DISPLAYS,
      getScreenSource: async () =>
        initial.screenSource === undefined
          ? { id: "screen:0:0", name: "Screen 1", displayId: "1" }
          : initial.screenSource,
      getSystemAudioStrategy: async () => initial.systemAudioStrategy ?? "desktop-capturer-legacy",
    },
  };

  window.api = api;
  return state;
}

import type { ReactElement } from "react";
import { render as rtlRender } from "@testing-library/react";
import { CaptureVisibilityProvider } from "@renderer/app/capture-visibility-context";
import { ClickThroughProvider } from "@renderer/app/click-through-context";
import { I18nRoot } from "@renderer/app/i18n-root";
import { PlatformProvider } from "@renderer/app/platform-context";
import { hydrateSettings } from "@renderer/app/settings-store";
import { ShortcutsProvider } from "@renderer/app/shortcuts-context";
import { SessionProvider } from "@renderer/features/session/session-context";
import {
  DEFAULT_LLM_MODEL_ID,
  SHORTCUT_DEFINITIONS,
  type AppSettings,
  type CaptureVisibilityStatus,
  type Platform,
  type ShortcutAction,
  type ShortcutSettings,
} from "@shared/types";

const DEFAULT_SHORTCUTS: ShortcutSettings = Object.fromEntries(
  SHORTCUT_DEFINITIONS.map((definition) => [definition.action, definition.macAccelerator]),
) as ShortcutSettings;

const DEFAULT_STATUS: Record<ShortcutAction, boolean> = Object.fromEntries(
  SHORTCUT_DEFINITIONS.map((definition) => [definition.action, true]),
) as Record<ShortcutAction, boolean>;

/** Exported so other tests seeding `AppSettings` (e.g. a `renderHook` wrapper that needs its own
 * provider) share this one definition instead of re-declaring a copy that can drift from it. */
export const DEFAULT_SETTINGS: AppSettings = {
  locale: "en",
  theme: "system",
  shortcuts: DEFAULT_SHORTCUTS,
  audioMode: "both",
  captureDisplayId: null,
  hasCompletedOnboarding: true,
  setupVersion: 1,
  transcriptionMode: "local-parakeet",
  answers: {
    version: 1,
    tier: "BYOK",
    vendor: "GEMINI",
    modelId: "gemini-3.8-flash",
    localModelId: DEFAULT_LLM_MODEL_ID,
  },
  microphoneDeviceId: null,
  saveCallAudio: false,
  liveCaptions: false,
  speakerDiarizationEnabled: true,
  callAudioConsentAcknowledged: false,
  callAudioRetentionDays: 30,
  // A settled person: the call-audio question was already put to them and the
  // rail's first-save note already dismissed, so neither one-time surface
  // covers a test about something else. Tests of those surfaces set `false`.
  callAudioPromptSeen: true,
  callAudioFirstStartNoteSeen: true,
};

/**
 * Renders inside the same providers `main.tsx` mounts, so components see
 * real translations. `captureVisible`/`clickThrough` default to `false`
 * (hidden from screen share / clicks land normally; `captureVisible` also
 * takes a full `CaptureVisibilityStatus` for a build that cannot hide) — matching `main.tsx`'s own bootstrap,
 * this is the initial value each provider starts with, independent of
 * whatever `installFakeApi()` was called with; pass the same value to both
 * when a test needs them to agree. `platform` defaults to `"mac"`, matching
 * `DEFAULT_SHORTCUTS`'s own use of `macAccelerator` — so an unrelated test
 * asserting a rendered accelerator label keeps seeing the same macOS symbols
 * it always has, unless it explicitly asks for another platform.
 */
export function renderWithProviders(
  ui: ReactElement,
  settings: AppSettings = DEFAULT_SETTINGS,
  captureVisible: boolean | CaptureVisibilityStatus = false,
  clickThrough = false,
  shortcuts: ShortcutSettings = DEFAULT_SHORTCUTS,
  shortcutStatus: Record<ShortcutAction, boolean> = DEFAULT_STATUS,
  platform: Platform = "mac",
) {
  // Seeds the settings store before anything renders, exactly as `main.tsx`
  // does — a plain call, not a provider in the tree (ADR-0018). Re-seeding on
  // every render keeps each test isolated from settings a previous one wrote.
  hydrateSettings(settings);

  return rtlRender(
    <PlatformProvider initialPlatform={platform}>
      <I18nRoot>
        <CaptureVisibilityProvider
          initialStatus={
            typeof captureVisible === "boolean"
              ? { visible: captureVisible, canHide: true }
              : captureVisible
          }
        >
          <ClickThroughProvider initialClickThrough={clickThrough}>
            <ShortcutsProvider initialShortcuts={shortcuts} initialStatus={shortcutStatus}>
              <SessionProvider>{ui}</SessionProvider>
            </ShortcutsProvider>
          </ClickThroughProvider>
        </CaptureVisibilityProvider>
      </I18nRoot>
    </PlatformProvider>,
  );
}

import type { ReactNode } from "react";
import { CaptureVisibilityProvider } from "@renderer/app/capture-visibility-context";
import { ClickThroughProvider } from "@renderer/app/click-through-context";
import { I18nRoot } from "@renderer/app/i18n-root";
import { SettingsProvider } from "@renderer/app/settings-context";
import { ShortcutsProvider } from "@renderer/app/shortcuts-context";
import {
  DEFAULT_LLM_MODEL_ID,
  SHORTCUT_DEFINITIONS,
  type AppSettings,
  type ShortcutAction,
  type ShortcutSettings,
} from "@shared/types";

/**
 * A local provider wrapper for `thread-view.performance.test.tsx` and
 * `thread-view.equivalence.test.tsx` specifically — not
 * `test/render.tsx`'s `renderWithProviders`, which returns a plain RTL
 * render result with no exposed way to `rerender` the *same* mounted tree
 * with fresh props while keeping the same providers instantiated. Both
 * tests need exactly that: feeding `<ThreadView>` a growing `events` array
 * against one continuous mount, simulating live arrival. `useTranslations()`
 * (used throughout `features/thread/`) needs `<I18nRoot>`, which itself
 * needs `<SettingsProvider>` and a fake `window.api` — install one with
 * `installFakeApi()` before rendering.
 */
export const TEST_SHORTCUTS: ShortcutSettings = Object.fromEntries(
  SHORTCUT_DEFINITIONS.map((definition) => [definition.action, definition.macAccelerator]),
) as ShortcutSettings;

const TEST_SHORTCUT_STATUS: Record<ShortcutAction, boolean> = Object.fromEntries(
  SHORTCUT_DEFINITIONS.map((definition) => [definition.action, true]),
) as Record<ShortcutAction, boolean>;

export const TEST_SETTINGS: AppSettings = {
  locale: "en",
  theme: "system",
  shortcuts: TEST_SHORTCUTS,
  audioMode: "both",
  captureDisplayId: null,
  hasCompletedOnboarding: true,
  transcriptionMode: "local-whisper",
  reasoningMode: "gemini",
  transcriptionModelId: "large-v3-turbo",
  localReasoningModelId: DEFAULT_LLM_MODEL_ID,
  recapReasoningMode: "local-llama",
  telemetryEnabled: false,
  deviceId: "00000000-0000-4000-8000-000000000000",
};

export function ThreadTestProviders({ children }: { children: ReactNode }) {
  return (
    <SettingsProvider initialSettings={TEST_SETTINGS}>
      <I18nRoot>
        <CaptureVisibilityProvider initialCaptureVisible={false}>
          <ClickThroughProvider initialClickThrough={false}>
            <ShortcutsProvider
              initialShortcuts={TEST_SHORTCUTS}
              initialStatus={TEST_SHORTCUT_STATUS}
            >
              {children}
            </ShortcutsProvider>
          </ClickThroughProvider>
        </CaptureVisibilityProvider>
      </I18nRoot>
    </SettingsProvider>
  );
}

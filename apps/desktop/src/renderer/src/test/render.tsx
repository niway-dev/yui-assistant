import type { ReactElement } from "react";
import { render as rtlRender } from "@testing-library/react";
import { CaptureVisibilityProvider } from "@renderer/app/capture-visibility-context";
import { I18nRoot } from "@renderer/app/i18n-root";
import { SettingsProvider } from "@renderer/app/settings-context";
import type { AppSettings } from "@shared/types";

const DEFAULT_SETTINGS: AppSettings = { locale: "en", theme: "system" };

/**
 * Renders inside the same providers `main.tsx` mounts, so components see
 * real translations. `captureVisible` defaults to `false` (protected) —
 * matching `main.tsx`'s own bootstrap, this is the initial value the
 * provider starts with, independent of whatever `installFakeApi()` was
 * called with; pass the same value to both when a test needs them to agree.
 */
export function renderWithProviders(
  ui: ReactElement,
  settings: AppSettings = DEFAULT_SETTINGS,
  captureVisible = false,
) {
  return rtlRender(
    <SettingsProvider initialSettings={settings}>
      <I18nRoot>
        <CaptureVisibilityProvider initialCaptureVisible={captureVisible}>
          {ui}
        </CaptureVisibilityProvider>
      </I18nRoot>
    </SettingsProvider>,
  );
}

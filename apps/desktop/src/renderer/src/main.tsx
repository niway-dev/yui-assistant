import "./assets/base.css";

import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./app/app";
import { CaptureVisibilityProvider } from "./app/capture-visibility-context";
import { I18nRoot } from "./app/i18n-root";
import { SettingsProvider } from "./app/settings-context";
import { ThemeEffect } from "./app/theme";

/**
 * Settings and the capture-visibility override are both read before the
 * first paint. Settings: so fetching them afterwards would not flash the
 * wrong language and palette. Capture visibility: so the "you are currently
 * exposed" banner (docs/adr/0008-debug-capture-visibility-toggle.md) can
 * never render "protected" for even one frame while the real window is, in
 * fact, visible in captures.
 */
async function bootstrap(): Promise<void> {
  const [settings, captureVisible] = await Promise.all([
    window.api.settings.get(),
    window.api.overlay.getCaptureVisible(),
  ]);

  createRoot(document.getElementById("root")!).render(
    <StrictMode>
      <SettingsProvider initialSettings={settings}>
        <ThemeEffect />
        <I18nRoot>
          <CaptureVisibilityProvider initialCaptureVisible={captureVisible}>
            <App />
          </CaptureVisibilityProvider>
        </I18nRoot>
      </SettingsProvider>
    </StrictMode>,
  );
}

void bootstrap();

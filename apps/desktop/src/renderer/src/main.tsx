import "./assets/base.css";

import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { resolveSurface } from "@shared/types";
import { installGlobalErrorReporting } from "./lib/log";
import { App } from "./app/app";
import {
  applyCaptureHiddenAttribute,
  blockDragWhileCaptureHidden,
  CaptureVisibilityProvider,
} from "./app/capture-visibility-context";
import { ClickThroughProvider } from "./app/click-through-context";
import { I18nRoot } from "./app/i18n-root";
import { PlatformProvider } from "./app/platform-context";
import { hydrateSettings, subscribeToSettings } from "./app/settings-store";
import { ShortcutsProvider } from "./app/shortcuts-context";
import { ThemeEffect } from "./app/theme";
import { SessionProvider } from "./features/session/session-context";

/**
 * Settings, the capture-visibility override, click-through, and the
 * shortcut bindings/status are all read before the first paint. Settings: so
 * fetching them afterwards would not flash the wrong language and palette.
 * Capture visibility and click-through: so their "this is the current state
 * right now" indicators (docs/adr/0066-visible-in-screen-share-is-a-product-mode.md,
 * docs/execution-plan.md Phase 3) can never render the wrong state for even
 * one frame. Shortcuts: so the editor doesn't flash "unregistered" for every
 * action while its first fetch is in flight. Platform: so `formatAccelerator`
 * never renders a shortcut label in the wrong operating system's alphabet
 * (Alt/Ctrl on a Mac, or ⌥/⌘ on Windows/Linux) for a frame either.
 */
async function bootstrap(): Promise<void> {
  // Reports a crash that never reaches React at all — thrown outside render,
  // or a rejected promise nobody awaited — so this surface still leaves a
  // trace instead of vanishing silently. `ErrorBoundary` (`app/app.tsx`)
  // covers the render-time half.
  installGlobalErrorReporting();

  // Which of the app's three windows this bundle is running in — main puts it
  // in the URL it loads (`src/main/windows/load-renderer.ts`), and this is
  // the only place the renderer reads it.
  const surface = resolveSurface(window.location.search);

  const [settings, captureVisibility, clickThrough, shortcuts, shortcutStatus, platform] =
    await Promise.all([
      window.api.settings.get(),
      window.api.overlay.getCaptureVisibility(),
      window.api.overlay.getClickThrough(),
      window.api.shortcuts.get(),
      window.api.shortcuts.getStatus(),
      window.api.app.getPlatform(),
    ]);

  // Seeds the settings store and subscribes it to main's broadcasts, before
  // the first paint for the reason this function's own comment gives. Not a
  // component: nothing renders settings, so nothing needs to be in the tree
  // for them to be readable (ADR-0018).
  hydrateSettings(settings);
  subscribeToSettings();

  // Synchronously, before the first render: a plain effect would run after the
  // first paint, and the cursor over a hidden window must never be non-default
  // for even one frame (issue #279). `CaptureVisibilityProvider` keeps it in
  // sync afterwards.
  applyCaptureHiddenAttribute(captureVisibility.visible);
  // Also while hidden: no drag may start, its OS-drawn ghost would show in a share.
  blockDragWhileCaptureHidden();

  createRoot(document.getElementById("root")!).render(
    <StrictMode>
      <PlatformProvider initialPlatform={platform}>
        <ThemeEffect />
        <I18nRoot>
          <CaptureVisibilityProvider initialStatus={captureVisibility}>
            <ClickThroughProvider initialClickThrough={clickThrough}>
              <ShortcutsProvider initialShortcuts={shortcuts} initialStatus={shortcutStatus}>
                {/* One current session, one copy of it: every panel that reads
                      `useSession()` must see the same one the moment it changes. */}
                <SessionProvider>
                  <App surface={surface} />
                </SessionProvider>
              </ShortcutsProvider>
            </ClickThroughProvider>
          </CaptureVisibilityProvider>
        </I18nRoot>
      </PlatformProvider>
    </StrictMode>,
  );
}

void bootstrap();

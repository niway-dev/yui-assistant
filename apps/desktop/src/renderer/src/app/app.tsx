import { useEffect, useRef, useState } from "react";
import { useTranslations } from "@invisible-assistant/i18n";
import { useAccount } from "@renderer/features/account/use-account";
import { WelcomeScreen } from "@renderer/features/account/welcome-screen";
import { BaseApp } from "@renderer/features/base/base-app";
import { SetupWizard } from "@renderer/features/onboarding/setup-wizard";
import { PanelSurface } from "@renderer/features/panel-surface/panel-surface";
import { RailPopover } from "@renderer/features/rail-popover/rail-popover";
import { WidgetSurface } from "@renderer/features/widget-surface/widget-surface";
import type { AppSurface } from "@shared/types";
import { useCaptureVisibility } from "./capture-visibility-context";
import { useClickThrough } from "./click-through-context";
import { TranslatedErrorBoundary } from "./error-boundary";
import { useSettings } from "./settings-store";
import styles from "./app.module.css";

/**
 * One renderer bundle, four surfaces (spec "One renderer bundle"): each
 * window passes the surface it read from its own URL (`main.tsx`), and this
 * is where that choice is made — the base app's sidebar frame (`BaseApp`),
 * the widget floating over the call, the panel beside it, or the rail's menu.
 */
export function App({ surface }: { surface: AppSurface }) {
  const t = useTranslations();
  const { captureVisible } = useCaptureVisibility();
  const { clickThroughEnabled } = useClickThrough();

  // Every surface shows these: content protection and click-through are
  // properties of a *window*, and the two session windows are exactly the
  // ones whose exposure matters most during a call.
  const captureVisibleBanner = (
    <>
      {/* Deliberately part of the app UI, not a separate OS-level indicator:
          this banner is itself painted inside the window, so it is visible
          in exactly the captures the override exposes the window to — a
          demo or bug-report recording made with this on shows, unambiguously,
          that protection was off. See docs/adr/0008-debug-capture-visibility-toggle.md. */}
      {captureVisible && (
        <div className={styles.captureVisibleBanner} role="status">
          {t("overlay.captureVisibleBanner")}
        </div>
      )}
    </>
  );
  const clickThroughBanner = (
    <>
      {/* A different colour and different copy from the capture-visible
          banner above on purpose — the two mean different things (screen
          capture vs. mouse input) and can be true at once; conflating their
          look would make that impossible to tell apart at a glance. */}
      {clickThroughEnabled && (
        <div className={styles.clickThroughBanner} role="status">
          {t("overlay.clickThroughBanner")}
        </div>
      )}
    </>
  );
  const banners = (
    <>
      {captureVisibleBanner}
      {clickThroughBanner}
    </>
  );

  // The two session windows: the widget that floats over the call, and the
  // panel beside it. No header, no navigation — and no onboarding either,
  // which is the base app's own first-run flow and would be an interruption
  // in either of them.
  /*
   * The widget gets no banner strip. Its window is the doc's 52px bar and
   * nothing else (`SESSION_WINDOW_SIZES`), so a strip either covers the
   * controls or pushes them out of the window — and this is the surface a
   * demo recording is most likely to be pointed at. It carries the same two
   * states on its own shell instead, as a coloured edge: see `Widget`'s
   * `exposure` prop and `widget.module.css`.
   */
  if (surface === "widget") {
    return (
      <div className={styles.shell}>
        <TranslatedErrorBoundary>
          <WidgetSurface />
        </TranslatedErrorBoundary>
      </div>
    );
  }

  // The rail's microphone and display menus: a small window of their own beside
  // the rail. No banners, no onboarding — it is a menu, not a surface.
  if (surface === "popover") {
    return (
      <div className={styles.shell}>
        <TranslatedErrorBoundary>
          <RailPopover />
        </TranslatedErrorBoundary>
      </div>
    );
  }

  if (surface === "panel") {
    return (
      <div className={styles.shell}>
        <TranslatedErrorBoundary>
          <PanelSurface />
        </TranslatedErrorBoundary>
        {/* No capture-visible banner here: the panel draws its own VISIBLE
            strip across its top edge (`Panel`), and two would say it twice. */}
        {clickThroughBanner}
      </div>
    );
  }

  return (
    <div className={styles.shell}>
      <TranslatedErrorBoundary>
        <MainSurface />
      </TranslatedErrorBoundary>
      {banners}
    </div>
  );
}

/**
 * What the main window shows, in order (ADR-0054 section 1):
 *
 * 1. nothing, until the first account read answers, so a signed-in person
 *    never sees a flash of the sign-in screen;
 * 2. the welcome screen, whenever the account is not signed in: a first run, and
 *    also someone who finished setup earlier and signed out;
 * 3. the setup wizard, when signed in and `hasCompletedOnboarding` is false;
 * 4. Home.
 *
 * Setup is a full-window screen, not a dialog over Home. A first run shows only
 * the wizard (Home is not even mounted); a replay hides Home but keeps it
 * mounted, so Cancel and "Keep as is" land on the page the person left.
 */
function MainSurface() {
  const account = useAccount();
  const { settings } = useSettings();
  // Re-enterable from Settings ("Run setup again") without touching the
  // persisted flag: `hasCompletedOnboarding` only gates the *automatic*
  // first-run display. Whether the setup was ever saved is a separate fact,
  // `setupVersion`, which only the wizard's own "Save as my default" writes
  // (NIW2-81).
  const [replayOnboarding, setReplayOnboarding] = useState(false);
  const signedIn = account?.state.status === "signed-in";
  const gate: "loading" | "welcome" | "setup" | "home" =
    account === null
      ? "loading"
      : !signedIn
        ? "welcome"
        : !settings.hasCompletedOnboarding || replayOnboarding
          ? "setup"
          : "home";

  // A replay only exists for a signed-in person; signing out drops it, so
  // signing back in lands on Home rather than reopening a stale wizard.
  useEffect(() => {
    if (gate === "welcome") setReplayOnboarding(false);
  }, [gate]);

  // The welcome screen sets the fixed setup layout itself and leaves it in place
  // for the wizard that follows. Going straight to Home (setup was done before)
  // is the one hand-over nobody else restores.
  const cameFromWelcome = useRef(false);
  useEffect(() => {
    if (gate === "welcome") {
      cameFromWelcome.current = true;
    } else if (gate !== "loading") {
      if (cameFromWelcome.current && gate === "home") void window.api.mainWindow.setMode("app");
      cameFromWelcome.current = false;
    }
  }, [gate]);

  // A plain placeholder, so the shell keeps its usual first child while the account loads.
  if (gate === "loading") return <div aria-hidden="true" />;
  if (gate === "welcome" && account !== null) return <WelcomeScreen snapshot={account} />;

  const settingUp = gate === "setup";
  const firstRunSetup = settingUp && !replayOnboarding;

  return (
    <>
      {settingUp && (
        <SetupWizard
          mode={replayOnboarding ? "replay" : "first-run"}
          onClose={() => setReplayOnboarding(false)}
        />
      )}
      {!firstRunSetup && (
        <div className={styles.surface} hidden={settingUp}>
          <BaseApp onReplayOnboarding={() => setReplayOnboarding(true)} />
        </div>
      )}
    </>
  );
}

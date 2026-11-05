import { useEffect, useRef, useState } from "react";
import { useTranslations } from "@invisible-assistant/i18n";
import { useAccount } from "@renderer/features/account/use-account";
import { WelcomeScreen } from "@renderer/features/account/welcome-screen";
import { BaseApp } from "@renderer/features/base/base-app";
import { SetupWizard } from "@renderer/features/onboarding/setup-wizard";
import { PanelSurface } from "@renderer/features/panel-surface/panel-surface";
import { RailPopover } from "@renderer/features/rail-popover/rail-popover";
import { ShareVisibilityIndicator } from "@renderer/features/share-visibility/share-visibility-indicator";
import { WidgetSurface } from "@renderer/features/widget-surface/widget-surface";
import { usesGhostGlass, type AppSurface } from "@shared/types";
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
  const { captureVisible, canHide } = useCaptureVisibility();
  const { clickThroughEnabled } = useClickThrough();

  // Click-through is a property of a *window*; the two session windows are
  // the ones whose behaviour matters most during a call, so each surface that
  // has room says it in a banner.
  const clickThroughBanner = (
    <>
      {/* A different colour and different copy from the share indicator on
          purpose — the two mean different things (screen capture vs. mouse
          input) and can be true at once; conflating their look would make
          that impossible to tell apart at a glance. */}
      {clickThroughEnabled && (
        <div className={styles.clickThroughBanner} role="status">
          {t("overlay.clickThroughBanner")}
        </div>
      )}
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
   * shared screen is most likely to show. It carries both states on its own
   * shell instead — the share indicator in its controls and a violet edge
   * while visible: see `Widget`'s `exposure` prop and `widget.module.css`.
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
  // the rail. No banners, no onboarding — it is a menu, not a surface. It
  // still says whether a share can see it, in its own footer (`RailPopover`).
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
        {/* No corner chip here: the panel carries the share indicator in its
            own header, strip and material (`Panel`), and two would say it twice. */}
        {clickThroughBanner}
      </div>
    );
  }

  // The main window: the share chip is always on it (ADR-0066, amended
  // 2026-10-21) — in the base app's top bar, and on the welcome and setup
  // screens, which have no top bar, as a corner chip in the title-bar strip
  // beside the traffic lights (`MainSurface` picks). The whole window takes
  // a violet edge while it is visible.
  // Status only: the mode changes in Settings. Deliberately painted inside
  // the window, not an OS-level indicator: it appears in exactly the captures
  // the mode exposes the window to, so a recording shows unambiguously that
  // the window was visible.
  //
  // `data-material`: while hidden, main has put the OS material behind this
  // window (ADR-0066), and the page's backgrounds become translucent tints so
  // it shows through. The same `usesGhostGlass` rule main applies it by.
  const material = usesGhostGlass({ visible: captureVisible, canHide }) ? "glass" : "solid";
  return (
    <div
      className={styles.shell}
      data-share={captureVisible ? "visible" : "hidden"}
      data-material={material}
      data-testid="main-shell"
    >
      <TranslatedErrorBoundary>
        <MainSurface />
      </TranslatedErrorBoundary>
      {clickThroughBanner}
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
  const { setCaptureVisible } = useCaptureVisibility();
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

  // First run only: onboarding is visible to screen capture so it can be filmed,
  // and goes back to hidden the moment it ends (ADR-0066 amendment 2026-11-05).
  // A replay and a returning sign-in leave the mode as it is, so opening them
  // during a screen share never exposes Yui. The wizard carries a toggle.
  const firstRun = account !== null && !settings.hasCompletedOnboarding && !replayOnboarding;
  const wasFirstRun = useRef(false);
  useEffect(() => {
    if (firstRun) {
      wasFirstRun.current = true;
      void setCaptureVisible(true);
    } else if (wasFirstRun.current) {
      wasFirstRun.current = false;
      void setCaptureVisible(false);
    }
  }, [firstRun]);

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

  // The share chip for the screens without a top bar. The base app carries
  // its own, in the bar; a replayed setup covers it, so the corner chip is
  // back while the wizard is up.
  // The wizard's stage rail is only 15rem wide, so its chip takes the short label.
  const cornerChip = gate !== "home" && (
    <ShareVisibilityIndicator variant={gate === "setup" ? "cornerCompact" : "corner"} />
  );

  // A plain placeholder, so the shell keeps its usual first child while the account loads.
  if (gate === "loading") {
    return (
      <>
        <div aria-hidden="true" />
        {cornerChip}
      </>
    );
  }
  if (gate === "welcome" && account !== null) {
    return (
      <>
        <WelcomeScreen snapshot={account} />
        {cornerChip}
      </>
    );
  }

  const settingUp = gate === "setup";
  const firstRunSetup = settingUp && !replayOnboarding;

  return (
    <>
      {cornerChip}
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

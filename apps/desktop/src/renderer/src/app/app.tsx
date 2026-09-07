import { useState } from "react";
import { useTranslations } from "@invisible-assistant/i18n";
import { HistoryPage } from "@renderer/features/history/history-page";
import { OnboardingFlow } from "@renderer/features/onboarding/onboarding-flow";
import { ProfilesPage } from "@renderer/features/profiles/profiles-page";
import { SessionSurface } from "@renderer/features/session-surface/session-surface";
import { SettingsPage } from "@renderer/features/settings/settings-page";
import { ShellPage } from "@renderer/features/shell/shell-page";
import type { AppSurface } from "@shared/types";
import { useCaptureVisibility } from "./capture-visibility-context";
import { useClickThrough } from "./click-through-context";
import { useSettings } from "./settings-context";
import styles from "./app.module.css";

const TABS = ["shell", "profiles", "history", "settings"] as const;
type Tab = (typeof TABS)[number];

/**
 * One renderer bundle, two surfaces (spec "One renderer bundle"): each window
 * passes the surface it read from its own URL (`main.tsx`), and this is where
 * that choice is made — the base app's tabbed shell, or the session window's
 * floating surface.
 *
 * The tabbed shell is the base app: local state is enough for it — a router
 * would earn its place once the app has deep links or more than a handful of
 * screens.
 */
export function App({ surface }: { surface: AppSurface }) {
  const [tab, setTab] = useState<Tab>("shell");
  const t = useTranslations();
  const { captureVisible } = useCaptureVisibility();
  const { clickThroughEnabled } = useClickThrough();
  const { settings, setHasCompletedOnboarding } = useSettings();
  // Re-enterable from Settings without touching the persisted flag — the
  // flag only gates the *automatic* first-run display (see
  // `settings-page.tsx`'s "Set up permissions again" button and
  // `docs/progress.md`'s Phase 4 entry).
  const [replayOnboarding, setReplayOnboarding] = useState(false);
  const showOnboarding = !settings.hasCompletedOnboarding || replayOnboarding;

  const finishOnboarding = (): void => {
    if (!settings.hasCompletedOnboarding) void setHasCompletedOnboarding(true);
    setReplayOnboarding(false);
  };

  // Both surfaces show these: content protection and click-through are
  // properties of a *window*, and the session window is exactly the one whose
  // exposure matters most during a call.
  const banners = (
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

  // The session window: the surface that floats over the call. No header, no
  // tabs, nothing to navigate to — and no onboarding either, which is the
  // base app's own first-run flow and would be an interruption here.
  if (surface === "session") {
    return (
      <div className={styles.shell}>
        {banners}
        <SessionSurface />
      </div>
    );
  }

  return (
    <div className={styles.shell}>
      {banners}
      <header className={styles.header}>
        <h1 className={styles.brand}>{t("common.appName")}</h1>
        <nav className={styles.nav}>
          {TABS.map((candidate) => (
            <button
              key={candidate}
              type="button"
              className={[styles.tab, candidate === tab && styles.tabActive]
                .filter(Boolean)
                .join(" ")}
              aria-current={candidate === tab ? "page" : undefined}
              onClick={() => setTab(candidate)}
            >
              {candidate === "shell"
                ? t("nav.shell")
                : candidate === "profiles"
                  ? t("nav.profiles")
                  : candidate === "history"
                    ? t("nav.history")
                    : t("settings.title")}
            </button>
          ))}
        </nav>
      </header>

      <main className={styles.main}>
        <div className={styles.content}>
          {tab === "shell" ? (
            <ShellPage />
          ) : tab === "profiles" ? (
            <ProfilesPage />
          ) : tab === "history" ? (
            <HistoryPage />
          ) : (
            <SettingsPage onReplayOnboarding={() => setReplayOnboarding(true)} />
          )}
        </div>
      </main>

      {showOnboarding && <OnboardingFlow onFinish={finishOnboarding} />}
    </div>
  );
}

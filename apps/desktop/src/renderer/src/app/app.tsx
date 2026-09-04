import { useState } from "react";
import { useTranslations } from "@invisible-assistant/i18n";
import { HistoryPage } from "@renderer/features/history/history-page";
import { OnboardingFlow } from "@renderer/features/onboarding/onboarding-flow";
import { ProfilesPage } from "@renderer/features/profiles/profiles-page";
import { SettingsPage } from "@renderer/features/settings/settings-page";
import { ShellPage } from "@renderer/features/shell/shell-page";
import { useCaptureVisibility } from "./capture-visibility-context";
import { useClickThrough } from "./click-through-context";
import { useSettings } from "./settings-context";
import styles from "./app.module.css";

const TABS = ["shell", "profiles", "history", "settings"] as const;
type Tab = (typeof TABS)[number];

/**
 * A two-tab shell. Local state is enough here — a router would earn its place
 * once the app has deep links or more than a handful of screens.
 *
 * The "shell" tab is Phase 1's placeholder (docs/execution-plan.md): it only
 * proves the process boundary and the typed IPC contract work end to end. The
 * real overlay — protected window, capture, live thread, reasoning — is
 * Phases 2 through 7, not this one.
 */
export function App() {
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

  return (
    <div className={styles.shell}>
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

import { useState } from "react";
import { useTranslations } from "@invisible-assistant/i18n";
import { SettingsPage } from "@renderer/features/settings/settings-page";
import { ShellPage } from "@renderer/features/shell/shell-page";
import styles from "./app.module.css";

const TABS = ["shell", "settings"] as const;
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

  return (
    <div className={styles.shell}>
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
              {candidate === "shell" ? t("nav.shell") : t("settings.title")}
            </button>
          ))}
        </nav>
      </header>

      <main className={styles.main}>
        <div className={styles.content}>{tab === "shell" ? <ShellPage /> : <SettingsPage />}</div>
      </main>
    </div>
  );
}

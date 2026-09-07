import { useState } from "react";
import { useTranslations } from "@invisible-assistant/i18n";
import { HistoryPage } from "@renderer/features/history/history-page";
import { useSessionHistory } from "@renderer/features/history/use-session-history";
import { ProfilesPage } from "@renderer/features/profiles/profiles-page";
import { useProfiles } from "@renderer/features/profiles/use-profiles";
import { SettingsPage } from "@renderer/features/settings/settings-page";
import { ShellPage } from "@renderer/features/shell/shell-page";
import { ShortcutsPage } from "@renderer/features/shortcuts/shortcuts-page";
import { Button } from "@renderer/ui/button";
import { Card } from "@renderer/ui/card";
import { Sidebar } from "./sidebar";
import styles from "./base.module.css";

/** "overlay" is removed once the Overlay page itself goes away (spec Block 5) — until then it stays reachable from the sidebar, unchanged. */
export const BASE_PAGES = [
  "home",
  "profiles",
  "history",
  "settings",
  "shortcuts",
  "overlay",
] as const;
export type BasePage = (typeof BASE_PAGES)[number];

export interface BaseAppProps {
  /** Re-triggers the first-run onboarding flow, threaded through to `SettingsPage` unchanged. */
  onReplayOnboarding: () => void;
}

/**
 * The base app frame (`docs/execution-plan.md` two-surface session flow,
 * Task 8): a sidebar and a scrolling content column, replacing the old
 * tabbed header on the main surface. Local `page` state is enough here, same
 * as the tab state it replaces — a router would earn its place once the app
 * has deep links or more than a handful of screens.
 *
 * Badge counts come from the same `useProfiles`/`useSessionHistory` hooks
 * `ProfilesPage`/`HistoryPage` already use — a second, independent fetch,
 * not state lifted out of those pages (Task 8 does not restructure them).
 */
export function BaseApp({ onReplayOnboarding }: BaseAppProps) {
  const [page, setPage] = useState<BasePage>("home");
  const { profiles } = useProfiles();
  const { sessions } = useSessionHistory();

  return (
    <div className={styles.grid}>
      <Sidebar
        page={page}
        onNavigate={setPage}
        counts={{ profiles: profiles.length, history: sessions.length }}
      />
      <main className={styles.main}>
        <div className={styles.content}>
          {page === "home" ? (
            <HomePage />
          ) : page === "profiles" ? (
            <ProfilesPage />
          ) : page === "history" ? (
            <HistoryPage />
          ) : page === "settings" ? (
            <SettingsPage onReplayOnboarding={onReplayOnboarding} />
          ) : page === "shortcuts" ? (
            <ShortcutsPage />
          ) : (
            <ShellPage />
          )}
        </div>
      </main>
    </div>
  );
}

/** Placeholder until Task 9 builds the real Home dashboard — just enough to prove the frame routes here by default. */
function HomePage() {
  const t = useTranslations();
  return (
    <Card title={t("home.title")}>
      <Button disabled>{t("session.startButton")}</Button>
    </Card>
  );
}

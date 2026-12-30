import { useCallback, useEffect, useState } from "react";
import { type MessageKey, useTranslations } from "@invisible-assistant/i18n";
import { TrialEndDialog } from "@renderer/features/account/trial-end-dialog";
import { FreeSessionsGate } from "@renderer/features/free-sessions/free-sessions-gate";
import { FreeSessionsNotice } from "@renderer/features/free-sessions/free-sessions-notice";
import { HistoryPage } from "@renderer/features/history/history-page";
import { useSessionHistory } from "@renderer/features/history/use-session-history";
import { HomePage } from "@renderer/features/home/home-page";
import { useSetupHandoff } from "@renderer/features/onboarding/setup-handoff";
import { ProfilesPage } from "@renderer/features/profiles/profiles-page";
import { ScriptsPage } from "@renderer/features/scripts/scripts-page";
import { useScripts } from "@renderer/features/scripts/use-scripts";
import { useProfiles } from "@renderer/features/profiles/use-profiles";
import { SettingsPage, type SettingsSection } from "@renderer/features/settings/settings-page";
import { ShareVisibilityIndicator } from "@renderer/features/share-visibility/share-visibility-indicator";
import { Sidebar } from "./sidebar";
import styles from "./base.module.css";

/** Every page the sidebar offers, in the order it lists them. */
export const BASE_PAGES = ["home", "profiles", "scripts", "history", "settings"] as const;
export type BasePage = (typeof BASE_PAGES)[number];

/**
 * The top bar's eyebrow per page (the Home v2 design's "Start a call"). A
 * `Record` so a new page does not compile until it has one.
 */
const TOP_BAR_EYEBROW: Record<BasePage, MessageKey> = {
  home: "home.eyebrow",
  profiles: "nav.profiles",
  scripts: "nav.scripts",
  history: "nav.history",
  settings: "settings.title",
};

export interface BaseAppProps {
  /** Re-triggers the first-run onboarding flow, threaded through to `SettingsPage` unchanged. */
  onReplayOnboarding: () => void;
}

/**
 * The base app frame (`docs/execution-plan.md` two-surface session flow,
 * Task 8): a sidebar and a content column, replacing the old tabbed header
 * on the main surface. Local `page` state is enough here, same as the tab
 * state it replaces — a router would earn its place once the app has deep
 * links or more than a handful of screens.
 *
 * Every page lays itself out to fill the column (Home's header and footer
 * stay put; History and Profiles are two panes that scroll on their own;
 * Settings has its own rail), so `.main` never scrolls. Home also
 * links out — "Change defaults" to Settings, and a previous session to
 * History with that session open — through the two callbacks it takes,
 * rather than by knowing about `BasePage` at all.
 *
 * Badge counts come from the same `useProfiles`/`useSessionHistory` hooks
 * `ProfilesPage`/`HistoryPage` already use — a second, independent fetch,
 * not state lifted out of those pages (Task 8 does not restructure them).
 */
export function BaseApp({ onReplayOnboarding }: BaseAppProps) {
  const t = useTranslations();
  const [page, setPage] = useState<BasePage>("home");
  /** The session History opens on, when Home named one; cleared by any other navigation. */
  const [historySessionId, setHistorySessionId] = useState<string | null>(null);
  /** The Settings row to land on, when Home named one ("Add a key"); cleared by any other navigation. */
  /** Set when Home sent the person to Profiles to create one; cleared by any other navigation. */
  const [profilesCreate, setProfilesCreate] = useState(false);
  const [settingsSection, setSettingsSection] = useState<SettingsSection | null>(null);
  const { profiles, refresh: refreshProfiles } = useProfiles();
  const { sessions } = useSessionHistory();
  const { scripts } = useScripts();
  // The setup wizard finished with a destination: Home, with its new profile
  // or the quick call selected. Home applies the selection and clears it;
  // this only brings Home up and refreshes the sidebar's profile count.
  const setupHandoff = useSetupHandoff((state) => state.pending);

  const navigate = useCallback((next: BasePage) => {
    setHistorySessionId(null);
    setSettingsSection(null);
    setProfilesCreate(false);
    setPage(next);
  }, []);

  useEffect(() => {
    if (setupHandoff === null) return;
    navigate("home");
    void refreshProfiles();
  }, [setupHandoff, navigate, refreshProfiles]);

  const openSettings = useCallback((section?: SettingsSection) => {
    setSettingsSection(section ?? null);
    setPage("settings");
  }, []);
  const openProfiles = useCallback((options?: { create?: boolean }) => {
    setProfilesCreate(options?.create === true);
    setPage("profiles");
  }, []);
  const openHistory = useCallback((sessionId?: string) => {
    setHistorySessionId(sessionId ?? null);
    setPage("history");
  }, []);

  return (
    <div className={styles.grid}>
      <Sidebar
        page={page}
        onNavigate={navigate}
        counts={{
          profiles: profiles.length,
          scripts: scripts?.length ?? 0,
          history: sessions.length,
        }}
      />
      <div className={styles.column}>
        {/* The Home v2 design's 42px top bar: the page's eyebrow and the share
            chip (ADR-0066). It never scrolls, so the chip never sits over a
            page's content, and it is the content column's drag strip. */}
        <header className={styles.topBar} data-testid="top-bar">
          <span className={styles.topBarEyebrow}>{t(TOP_BAR_EYEBROW[page])}</span>
          <ShareVisibilityIndicator variant="bar" />
        </header>
        <main className={styles.main} data-layout="fill">
          {page === "home" ? (
            <HomePage
              onOpenSettings={openSettings}
              onOpenHistory={openHistory}
              onOpenProfiles={openProfiles}
              onOpenSetup={onReplayOnboarding}
            />
          ) : page === "history" ? (
            <HistoryPage initialSessionId={historySessionId} />
          ) : page === "scripts" ? (
            <ScriptsPage />
          ) : page === "settings" ? (
            <SettingsPage onReplayOnboarding={onReplayOnboarding} focusSection={settingsSection} />
          ) : (
            <ProfilesPage startCreating={profilesCreate} onOpenHome={() => navigate("home")} />
          )}
        </main>
      </div>
      <TrialEndDialog
        onSwitchLocal={() => openSettings("localModel")}
        onUseOwnKey={() => openSettings("geminiKey")}
      />
      <FreeSessionsNotice />
      <FreeSessionsGate />
    </div>
  );
}

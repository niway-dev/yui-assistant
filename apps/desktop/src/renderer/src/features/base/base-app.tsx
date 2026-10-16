import { useCallback, useEffect, useState } from "react";
import { HistoryPage } from "@renderer/features/history/history-page";
import { useSessionHistory } from "@renderer/features/history/use-session-history";
import { HomePage } from "@renderer/features/home/home-page";
import { useSetupHandoff } from "@renderer/features/onboarding/setup-handoff";
import { ProfilesPage } from "@renderer/features/profiles/profiles-page";
import { useProfiles } from "@renderer/features/profiles/use-profiles";
import { SettingsPage, type SettingsSection } from "@renderer/features/settings/settings-page";
import { ShortcutsPage } from "@renderer/features/shortcuts/shortcuts-page";
import { Sidebar } from "./sidebar";
import styles from "./base.module.css";

/** Every page the sidebar offers, in the order it lists them. */
export const BASE_PAGES = ["home", "profiles", "history", "settings", "shortcuts"] as const;
export type BasePage = (typeof BASE_PAGES)[number];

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
 * Home and History lay themselves out to fill the column (Home's header and
 * footer stay put; History is two panes that scroll on their own), so they
 * are mounted without the centred, scrolling `.content` wrapper the other
 * pages share. Home also
 * links out — "Change defaults" to Settings, and a previous session to
 * History with that session open — through the two callbacks it takes,
 * rather than by knowing about `BasePage` at all.
 *
 * Badge counts come from the same `useProfiles`/`useSessionHistory` hooks
 * `ProfilesPage`/`HistoryPage` already use — a second, independent fetch,
 * not state lifted out of those pages (Task 8 does not restructure them).
 */
export function BaseApp({ onReplayOnboarding }: BaseAppProps) {
  const [page, setPage] = useState<BasePage>("home");
  /** The session History opens on, when Home named one; cleared by any other navigation. */
  const [historySessionId, setHistorySessionId] = useState<string | null>(null);
  /** The Settings row to land on, when Home named one ("Add a key"); cleared by any other navigation. */
  /** Set when Home sent the person to Profiles to create one; cleared by any other navigation. */
  const [profilesCreate, setProfilesCreate] = useState(false);
  const [settingsSection, setSettingsSection] = useState<SettingsSection | null>(null);
  const { profiles, refresh: refreshProfiles } = useProfiles();
  const { sessions } = useSessionHistory();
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
        counts={{ profiles: profiles.length, history: sessions.length }}
      />
      <main
        className={styles.main}
        data-layout={page === "home" || page === "history" ? "fill" : undefined}
      >
        {page === "home" ? (
          <HomePage
            onOpenSettings={openSettings}
            onOpenHistory={openHistory}
            onOpenProfiles={openProfiles}
            onOpenSetup={onReplayOnboarding}
          />
        ) : page === "history" ? (
          <HistoryPage
            initialSessionId={historySessionId}
            // "Continue thread": Home, with that thread's profile selected —
            // the same one-shot hand-over the setup wizard uses, which also
            // brings Home up (the effect above).
            onContinueThread={(slug) => useSetupHandoff.getState().set({ kind: "profile", slug })}
          />
        ) : (
          <div className={styles.content}>
            {page === "profiles" ? (
              <ProfilesPage startCreating={profilesCreate} onOpenHome={() => navigate("home")} />
            ) : page === "settings" ? (
              <SettingsPage
                onReplayOnboarding={onReplayOnboarding}
                focusSection={settingsSection}
              />
            ) : (
              <ShortcutsPage />
            )}
          </div>
        )}
      </main>
    </div>
  );
}

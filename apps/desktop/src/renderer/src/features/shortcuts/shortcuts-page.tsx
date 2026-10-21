import { useTranslations } from "@invisible-assistant/i18n";
import { ShortcutsSection } from "@renderer/features/settings/shortcuts-section";
import settingsStyles from "@renderer/features/settings/settings.module.css";

/**
 * The Shortcuts sidebar page — the same `ShortcutsSection` Settings shows,
 * also reachable on its own. The redesigned section no longer carries its own
 * title (Settings draws that above every section), so this page draws the same
 * header. The design moves Shortcuts out of the main sidebar; that is a shell
 * change, not part of the section restyle.
 */
export function ShortcutsPage() {
  const t = useTranslations();
  return (
    <>
      <header className={settingsStyles.sectionHeader}>
        <h1 className={settingsStyles.sectionTitle}>{t("settings.sectionShortcuts")}</h1>
        <p className={settingsStyles.sectionSubtitle}>{t("settings.sectionShortcutsSubtitle")}</p>
      </header>
      <ShortcutsSection />
    </>
  );
}

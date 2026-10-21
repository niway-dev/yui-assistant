import { useTranslations } from "@invisible-assistant/i18n";
import { SettingsCard, SettingsRow } from "./settings-primitives";

/**
 * Settings › Privacy and data. Nothing here is a control yet: there is no
 * bridge call for the data folder, its size, a retention period or a delete
 * of every call, so the section only states where things are kept rather than
 * drawing controls that would do nothing.
 */
export function DataSection() {
  const t = useTranslations();

  return (
    <SettingsCard data-testid="settings-data">
      <SettingsRow
        title={t("settings.dataStoredTitle")}
        description={t("settings.dataStoredDescription")}
      />
    </SettingsCard>
  );
}

import { useTranslations } from "@invisible-assistant/i18n";
import type { AutosaveState } from "./use-autosave-region";
import styles from "./profiles.module.css";

function formatTime(epochMs: number): string {
  const date = new Date(epochMs);
  return `${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`;
}

export interface SaveStatusProps {
  state: AutosaveState;
  lastSavedAt: number | null;
  errorMessage: string | null;
  /** Show a plain "Saved" pill while nothing is pending (the editor header: the design's pill is always there). */
  showIdle?: boolean;
}

/** "Saving… / Saved HH:MM / Save failed" — the visible autosave state every region carries (D30). */
export function SaveStatus({ state, lastSavedAt, errorMessage, showIdle }: SaveStatusProps) {
  const t = useTranslations();

  if (state === "saving") {
    return (
      <span className={styles.saveStatus} data-state={state} role="status">
        {t("profiles.saving")}
      </span>
    );
  }
  if (state === "saved" && lastSavedAt !== null) {
    return (
      <span className={styles.saveStatus} data-state={state} role="status">
        {t("profiles.saved", { time: formatTime(lastSavedAt) })}
      </span>
    );
  }
  if (state === "error") {
    return (
      <span className={`${styles.saveStatus} ${styles.saveStatusError}`} role="status">
        {t("profiles.saveFailed", { error: errorMessage ?? "" })}
      </span>
    );
  }
  if (showIdle && state === "dirty") {
    return (
      <span className={styles.saveStatus} data-state="dirty" role="status">
        {t("profiles.unsaved")}
      </span>
    );
  }
  if (showIdle && state === "idle") {
    return (
      <span className={styles.saveStatus} data-state="saved" role="status">
        {t("profiles.savedIdle")}
      </span>
    );
  }
  return null;
}

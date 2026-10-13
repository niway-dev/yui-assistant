import { useTranslations } from "@invisible-assistant/i18n";
import { TextField } from "@renderer/ui/text-field";
import styles from "./setup-wizard.module.css";

export function ProfileStep({
  name,
  notes,
  onName,
  onNotes,
}: {
  name: string;
  notes: string;
  onName: (name: string) => void;
  onNotes: (notes: string) => void;
}) {
  const t = useTranslations();
  return (
    <>
      <div className={styles.form}>
        <label className={styles.field}>
          <span className={styles.fieldLabel}>{t("onboarding.profileNameLabel")}</span>
          <TextField
            value={name}
            placeholder={t("onboarding.profileNamePlaceholder")}
            onChange={(event) => onName(event.target.value)}
          />
        </label>
        <label className={styles.field}>
          <span className={styles.fieldLabel}>{t("onboarding.profileKnowLabel")}</span>
          <textarea
            className={styles.textarea}
            rows={4}
            value={notes}
            placeholder={t("onboarding.profileKnowPlaceholder")}
            onChange={(event) => onNotes(event.target.value)}
          />
        </label>
      </div>
      <p className={styles.note}>{t("onboarding.profileNote")}</p>
    </>
  );
}

import { useTranslations } from "@invisible-assistant/i18n";
import { Button } from "@renderer/ui/button";
import styles from "./profiles.module.css";

export interface ConfirmDialogProps {
  title: string;
  description: string;
  confirmLabel: string;
  onConfirm: () => void;
  onCancel: () => void;
}

/**
 * An in-app, testable confirmation step — never a bare delete button (D30:
 * "the app gains code that can delete a person's own notes, so deletion
 * needs guards and a confirmation rather than a button"). Deliberately not
 * the native `window.confirm()`: an in-app dialog is exercised by the same
 * component tests as everything else in this feature, and its copy goes
 * through the i18n catalog like every other string in this app (ADR-0004).
 */
export function ConfirmDialog({
  title,
  description,
  confirmLabel,
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  const t = useTranslations();
  return (
    <div className={styles.confirmOverlay} role="presentation" onClick={onCancel}>
      <div
        className={styles.confirmDialog}
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="confirm-dialog-title"
        onClick={(event) => event.stopPropagation()}
      >
        <h3 id="confirm-dialog-title" className={styles.confirmTitle}>
          {title}
        </h3>
        <p className={styles.confirmDescription}>{description}</p>
        <div className={styles.confirmActions}>
          <Button type="button" variant="secondary" onClick={onCancel}>
            {t("profiles.cancel")}
          </Button>
          <Button type="button" variant="danger" onClick={onConfirm}>
            {confirmLabel}
          </Button>
        </div>
      </div>
    </div>
  );
}

import { useEffect, useRef } from "react";
import { Eye } from "lucide-react";
import { useTranslations } from "@invisible-assistant/i18n";
import { Button } from "@renderer/ui/button";
import styles from "./visible-start-dialog.module.css";

export interface VisibleStartDialogProps {
  /** Starts the call as it is: visible in screen share. */
  onStartVisible: () => void;
  /** Hides the app from screen share first, then starts the call. */
  onHideAndStart: () => void;
  onCancel: () => void;
}

/**
 * The step Home inserts before a call starts while "Visible in screen share"
 * is on (ADR-0063): the call's rail and panel would show in the user's share
 * from the first second, so starting that way is a choice made on purpose,
 * never by habit. While hidden there is no extra step.
 *
 * Focus lands on Cancel and Esc cancels, so a reflexive Enter never starts a
 * visible call.
 */
export function VisibleStartDialog({
  onStartVisible,
  onHideAndStart,
  onCancel,
}: VisibleStartDialogProps) {
  const t = useTranslations();
  const dialogRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    dialogRef.current?.querySelector<HTMLButtonElement>("[data-cancel]")?.focus();
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      onCancel();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onCancel]);

  return (
    <div className={styles.overlay} role="presentation" onClick={onCancel}>
      <div
        ref={dialogRef}
        className={styles.dialog}
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="visible-start-title"
        aria-describedby="visible-start-body"
        data-testid="visible-start-dialog"
        onClick={(event) => event.stopPropagation()}
      >
        <div className={styles.head}>
          <span className={styles.tile} aria-hidden="true">
            <Eye size={14} />
          </span>
          <h3 id="visible-start-title" className={styles.title}>
            {t("home.visibleStartTitle")}
          </h3>
        </div>
        <p id="visible-start-body" className={styles.body}>
          {t("home.visibleStartBody")}
        </p>
        <div className={styles.actions}>
          <Button type="button" variant="ghost" data-cancel onClick={onCancel}>
            {t("home.visibleStartCancel")}
          </Button>
          <span className={styles.spacer} />
          <Button type="button" variant="secondary" onClick={onHideAndStart}>
            {t("home.visibleStartHide")}
          </Button>
          <Button type="button" variant="primary" onClick={onStartVisible}>
            {t("home.visibleStartConfirm")}
          </Button>
        </div>
      </div>
    </div>
  );
}

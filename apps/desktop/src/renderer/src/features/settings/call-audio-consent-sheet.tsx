import { useEffect } from "react";
import { useTranslations } from "@invisible-assistant/i18n";
import type { CallAudioRetentionDays } from "@shared/types";
import { Button } from "@renderer/ui/button";
import styles from "./call-audio-consent-sheet.module.css";

const RETENTION_KEY = {
  30: "settings.consentRetention30",
  90: "settings.consentRetention90",
  forever: "settings.consentRetentionForever",
} as const;

/** Passed as a value: a literal `<call>` in a message would parse as a rich-text tag. */
const CALL_AUDIO_PATH = "Application Support/Yui/sessions/<call>/audio";

export interface CallAudioConsentSheetProps {
  retentionDays: CallAudioRetentionDays;
  onConfirm: () => void;
  onDecline: () => void;
}

/**
 * The one-time sheet shown the first time "Save call audio" is turned on:
 * what is saved, where, for how long, that nothing is uploaded, and whose
 * job it is to tell the other people. In-DOM (ADR-0073), never a native
 * dialog. Escape and a click outside both mean "Not now".
 */
export function CallAudioConsentSheet({
  retentionDays,
  onConfirm,
  onDecline,
}: CallAudioConsentSheetProps) {
  const t = useTranslations();

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onDecline();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onDecline]);

  return (
    <div className={styles.overlay} role="presentation" onClick={onDecline}>
      <div
        className={styles.sheet}
        role="dialog"
        aria-modal="true"
        aria-labelledby="call-audio-consent-title"
        data-testid="call-audio-consent"
        onClick={(event) => event.stopPropagation()}
      >
        <h3 id="call-audio-consent-title" className={styles.title}>
          {t("settings.consentTitle")}
        </h3>
        <ul className={styles.list}>
          <li>{t("settings.consentWhat")}</li>
          <li>{t("settings.consentWhere", { path: CALL_AUDIO_PATH })}</li>
          <li>
            {t("settings.consentHowLong", {
              retention: t(RETENTION_KEY[retentionDays ?? "forever"]),
            })}
          </li>
          <li>{t("settings.consentLocal")}</li>
        </ul>
        <p className={styles.responsibility}>{t("settings.consentResponsibility")}</p>
        <div className={styles.actions}>
          <Button type="button" variant="secondary" onClick={onDecline}>
            {t("settings.consentDecline")}
          </Button>
          <Button type="button" onClick={onConfirm}>
            {t("settings.consentConfirm")}
          </Button>
        </div>
      </div>
    </div>
  );
}

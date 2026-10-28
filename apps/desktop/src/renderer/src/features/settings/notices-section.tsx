import { useEffect, useState } from "react";
import { useTranslations } from "@invisible-assistant/i18n";
import { SettingsCard, SettingsFootnote } from "./settings-primitives";
import styles from "./notices-section.module.css";

/**
 * Settings › Licenses: the text of THIRD_PARTY_NOTICES.md and `licenses/`, read
 * by main from the app's resources (`notices.get()`), drawn in the window. No
 * dialog, no external link: the text is part of the app. `undefined` while it
 * loads, `null` when main could not find the file.
 */
export function NoticesSection() {
  const t = useTranslations();
  const [text, setText] = useState<string | null | undefined>(undefined);

  useEffect(() => {
    let live = true;
    window.api.notices
      .get()
      .then((value) => live && setText(value))
      .catch(() => live && setText(null));
    return () => {
      live = false;
    };
  }, []);

  return (
    <>
      <SettingsCard data-testid="settings-notices-card">
        {text === undefined ? (
          <p className={styles.status}>{t("common.loading")}</p>
        ) : text === null ? (
          <p className={styles.status} role="alert">
            {t("licenses.missing")}
          </p>
        ) : (
          // tabIndex makes the scroll area reachable by keyboard.
          <section className={styles.viewer} aria-label={t("licenses.viewerLabel")} tabIndex={0}>
            <pre className={styles.text}>{text}</pre>
          </section>
        )}
      </SettingsCard>
      <SettingsFootnote>{t("licenses.hint")}</SettingsFootnote>
    </>
  );
}

import { useLocale, useTranslations } from "@invisible-assistant/i18n";
import { FileText, Pencil, Plus, Trash2 } from "lucide-react";
import { formatSessionDate } from "@renderer/features/home/session-meta";
import { Button } from "@renderer/ui/button";
import { formatScriptSize } from "./script-stamp";
import { useScriptActions } from "./use-script-actions";
import { useScripts } from "./use-scripts";
import styles from "./scripts-page.module.css";

/**
 * The main window's Scripts screen (ADR-0090): every app-wide script, most
 * recently used first, with New, Edit and Delete through the same dialogs the
 * panel's Script tab uses. The list follows `scripts:changed`, so a script
 * saved from the panel mid-session shows here at once, and the other way round.
 */
export function ScriptsPage() {
  const t = useTranslations();
  const locale = useLocale();
  const { scripts } = useScripts();
  const actions = useScriptActions({});

  return (
    <section className={styles.page} data-testid="scripts-page">
      <header className={styles.header}>
        <div>
          <h2 className={styles.title}>{t("scripts.title")}</h2>
          <p className={styles.explainer}>{t("scripts.explainer")}</p>
        </div>
        <Button variant="primary" data-testid="scripts-new" onClick={actions.openNew}>
          <Plus size={14} aria-hidden="true" />
          {t("scripts.new")}
        </Button>
      </header>

      {actions.error && (
        <p className={styles.error} role="alert">
          {actions.error}
        </p>
      )}

      {scripts === undefined ? (
        <p className={styles.hint}>{t("scripts.loading")}</p>
      ) : scripts.length === 0 ? (
        <div className={styles.empty} data-testid="scripts-empty">
          <p className={styles.emptyTitle}>{t("scripts.emptyTitle")}</p>
          <p className={styles.emptyBody}>{t("scripts.emptyBody")}</p>
        </div>
      ) : (
        <ul className={styles.list} data-testid="scripts-list">
          {scripts.map((script) => (
            <li key={script.filename} className={styles.row} data-testid="scripts-row">
              <FileText size={15} className={styles.icon} aria-hidden="true" />
              <span className={styles.name}>{script.title}</span>
              <span className={styles.meta}>{formatScriptSize(script.content)}</span>
              <span className={styles.spacer} />
              <span className={styles.meta}>
                {t("scripts.lastUsed", { when: formatSessionDate(locale, script.lastUsedAt) })}
              </span>
              <Button
                variant="ghost"
                iconOnly
                aria-label={t("scripts.editNamed", { title: script.title })}
                onClick={() => actions.openEdit(script)}
              >
                <Pencil size={14} aria-hidden="true" />
              </Button>
              <Button
                variant="ghost"
                iconOnly
                aria-label={t("scripts.deleteNamed", { title: script.title })}
                onClick={() => actions.openDelete(script)}
              >
                <Trash2 size={14} aria-hidden="true" />
              </Button>
            </li>
          ))}
        </ul>
      )}

      {actions.dialogs}
    </section>
  );
}

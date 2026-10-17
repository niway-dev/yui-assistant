import { useTranslations } from "@invisible-assistant/i18n";
import { FileText } from "lucide-react";
import { YuiFace } from "@renderer/ui/yui-face";
import styles from "./bring-panel.module.css";

/** One item left open in an earlier call of the thread, offered for this one. */
export interface CarriedItem {
  id: string;
  text: string;
  /** Whether it joins this call's checklist. Unticked means "not this call", never "done". */
  keep: boolean;
}

/** What the selected profile brings into the call. */
export interface BringSnapshot {
  checklist: string[];
  notes: string[];
}

export interface BringPanelProps {
  snapshot: BringSnapshot;
  /** "3 Sep" — the thread's last call, or `null` before the first one. */
  lastCallText: string | null;
  /**
   * What was left open last time. `undefined` while nothing produces these
   * yet: the column is not drawn at all rather than drawn empty, because an
   * empty "Left open" would claim the last call left nothing open. See
   * `docs/backlog/2026-10-16-threads-history-and-carryover.md`.
   */
  carried?: CarriedItem[];
  onToggleCarried?: (id: string) => void;
  onEditProfile: () => void;
}

/**
 * "Yui will bring to this call" (Claude Design "App 1 Home"): the selected
 * profile's checklist and notes — what Start brings into the session — and,
 * once threads exist, what was left open in the thread being continued.
 */
export function BringPanel({
  snapshot,
  lastCallText,
  carried,
  onToggleCarried,
  onEditProfile,
}: BringPanelProps) {
  const t = useTranslations();
  return (
    <section className={styles.panel} aria-label={t("home.bringTitle")}>
      <header className={styles.header}>
        <YuiFace className={styles.face} size={16} state="idle" />
        <h2 className={styles.title}>{t("home.bringTitle")}</h2>
        <button type="button" className={styles.link} onClick={onEditProfile}>
          {t("home.editProfile")}
        </button>
      </header>
      <div className={styles.columns} data-carried={carried !== undefined || undefined}>
        {carried !== undefined && (
          <div className={styles.column}>
            <h3 className={`${styles.kicker} ${styles.kickerOpen}`}>
              {lastCallText ? t("home.leftOpenOn", { date: lastCallText }) : t("home.leftOpen")}
            </h3>
            {carried.length === 0 ? (
              <p className={styles.empty}>
                {lastCallText ? t("home.nothingLeftOpen") : t("home.firstCallInThread")}
              </p>
            ) : (
              <>
                <ul className={styles.list}>
                  {carried.map((item) => (
                    <li key={item.id}>
                      <label className={styles.carried} data-dropped={!item.keep || undefined}>
                        <input
                          type="checkbox"
                          checked={item.keep}
                          onChange={() => onToggleCarried?.(item.id)}
                        />
                        <span>{item.text}</span>
                      </label>
                    </li>
                  ))}
                </ul>
                <p className={styles.hint}>{t("home.carriedHint")}</p>
              </>
            )}
          </div>
        )}
        <div className={styles.column}>
          <h3 className={styles.kicker}>
            {t("home.bringChecklist", { count: snapshot.checklist.length })}
          </h3>
          {snapshot.checklist.length === 0 ? (
            <p className={styles.empty}>{t("home.noChecklist")}</p>
          ) : (
            <ul className={styles.list}>
              {snapshot.checklist.map((line, index) => (
                <li key={`${index}-${line}`} className={styles.check}>
                  <span className={styles.box} aria-hidden="true" />
                  {line}
                </li>
              ))}
            </ul>
          )}
        </div>
        <div className={styles.column}>
          <h3 className={styles.kicker}>{t("home.bringNotes")}</h3>
          {snapshot.notes.length === 0 ? (
            <p className={styles.empty}>{t("home.noNotes")}</p>
          ) : (
            <ul className={styles.list}>
              {snapshot.notes.map((name) => (
                <li key={name} className={styles.note}>
                  <FileText className={styles.noteIcon} aria-hidden="true" />
                  {name}
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </section>
  );
}

import { useState, type FormEvent } from "react";
import { useTranslations } from "@invisible-assistant/i18n";
import { Check, Plus } from "lucide-react";
import { CHECKLIST_TEXT_MAX_LENGTH } from "@shared/types";
import styles from "./checklist-tab.module.css";
import type { SessionChecklist } from "./use-session-checklist";

export interface ChecklistTabProps {
  /** `null` while the list has not answered yet; drawn as the empty state's quiet twin (nothing). */
  checklist: SessionChecklist | null;
  profileName: string | null;
  onToggle(itemId: string): void;
}

/**
 * The Checklist view: header with progress, then every item, in the order it
 * was added. Ticking an item mutes it in place — it never moves, because a
 * list that reorders under your hand is one you stop trusting mid-call.
 *
 * Each row is a `role="checkbox"` button, so Tab reaches every row and Space
 * or Enter toggles it (a native button turns both keys into a click).
 */
export function ChecklistTab({ checklist, profileName, onToggle }: ChecklistTabProps) {
  const t = useTranslations();
  const items = checklist?.items ?? [];
  const total = checklist?.total ?? 0;
  const done = checklist?.done ?? 0;
  const allDone = total > 0 && done === total;

  return (
    <div className={styles.view} data-testid="checklist-tab">
      <header className={styles.header}>
        <div className={styles.titleRow}>
          <h2 className={styles.title}>{t("panel.checklist")}</h2>
          <span
            className={`${styles.summary} ${allDone ? styles.summaryComplete : ""}`}
            data-testid="checklist-summary"
          >
            {total === 0 ? t("checklist.summaryEmpty") : t("checklist.summary", { done, total })}
          </span>
          {profileName && <span className={styles.profileName}>{profileName}</span>}
        </div>
        {total > 0 && (
          <div className={styles.progress} aria-hidden="true">
            <div
              className={`${styles.progressBar} ${allDone ? styles.progressBarComplete : ""}`}
              style={{ width: `${(done / total) * 100}%` }}
              data-testid="checklist-progress"
            />
          </div>
        )}
      </header>

      {total === 0 ? (
        <div className={styles.empty} data-testid="checklist-empty">
          <p className={styles.emptyTitle}>{t("checklist.emptyTitle")}</p>
          <p className={styles.emptyBody}>{t("checklist.emptyBody")}</p>
        </div>
      ) : (
        <ul className={styles.list} data-testid="checklist-list">
          {items.map((item) => (
            <li key={item.id}>
              <button
                type="button"
                role="checkbox"
                aria-checked={item.done}
                className={`${styles.row} ${item.done ? styles.rowDone : ""}`}
                data-testid="checklist-row"
                onClick={() => onToggle(item.id)}
              >
                <span
                  className={`${styles.box} ${item.done ? styles.boxDone : ""}`}
                  aria-hidden="true"
                >
                  {item.done && <Check size={12} strokeWidth={3} />}
                </span>
                <span className={styles.text}>{item.text}</span>
              </button>
            </li>
          ))}
          {allDone && (
            <li className={styles.allDone} data-testid="checklist-all-done">
              {t("checklist.allDone")}
            </li>
          )}
        </ul>
      )}
    </div>
  );
}

export interface AddReminderProps {
  onAdd(text: string): void;
}

/** The footer on the Checklist tab: Enter adds the line at the end of the list. */
export function AddReminder({ onAdd }: AddReminderProps) {
  const t = useTranslations();
  const [value, setValue] = useState("");

  const submit = (event: FormEvent): void => {
    event.preventDefault();
    const text = value.trim();
    if (text.length === 0) return;
    onAdd(text);
    setValue("");
  };

  return (
    <form className={styles.addForm} onSubmit={submit} data-testid="add-reminder">
      <Plus size={14} className={styles.addIcon} aria-hidden="true" />
      <input
        className={styles.addInput}
        type="text"
        value={value}
        maxLength={CHECKLIST_TEXT_MAX_LENGTH}
        placeholder={t("checklist.addPlaceholder")}
        aria-label={t("checklist.addPlaceholder")}
        onChange={(event) => setValue(event.target.value)}
      />
    </form>
  );
}

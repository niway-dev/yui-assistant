import { useState, type FormEvent } from "react";
import { useTranslations } from "@invisible-assistant/i18n";
import type { MeetingDto } from "@shared/types";
import { Button } from "@renderer/ui/button";
import { TextField } from "@renderer/ui/text-field";
import styles from "./history.module.css";

/** A name and Create / Cancel — used to start a thread from the list and from the picker. */
export function NewThreadForm({
  onCreate,
  onCancel,
}: {
  onCreate: (name: string) => void;
  onCancel: () => void;
}) {
  const t = useTranslations();
  const [name, setName] = useState("");
  const submit = (event: FormEvent): void => {
    event.preventDefault();
    const trimmed = name.trim();
    if (trimmed) onCreate(trimmed);
  };
  return (
    <form className={styles.nameForm} onSubmit={submit}>
      <TextField
        autoFocus
        value={name}
        placeholder={t("history.newThreadPlaceholder")}
        aria-label={t("history.newThreadPlaceholder")}
        onChange={(event) => setName(event.target.value)}
      />
      <div className={styles.formActions}>
        <Button type="button" variant="ghost" onClick={onCancel}>
          {t("history.cancel")}
        </Button>
        <Button type="submit" variant="primary" disabled={name.trim() === ""}>
          {t("history.create")}
        </Button>
      </div>
    </form>
  );
}

/**
 * Where the checked calls go: an existing thread, or a new one made on the
 * spot. In-app, like every confirmation in this app — never a native dialog.
 */
export function AddToThreadDialog({
  threads,
  onPick,
  onCreate,
  onCancel,
}: {
  threads: readonly MeetingDto[];
  onPick: (slug: string) => void;
  onCreate: (name: string) => void;
  onCancel: () => void;
}) {
  const t = useTranslations();
  const [creating, setCreating] = useState(false);
  return (
    <div className={styles.dialogOverlay} role="presentation" onClick={onCancel}>
      <div
        className={styles.dialog}
        role="dialog"
        aria-modal="true"
        aria-label={t("history.addToThreadTitle")}
        onClick={(event) => event.stopPropagation()}
      >
        <h3 className={styles.dialogTitle}>{t("history.addToThreadTitle")}</h3>
        <ul className={styles.pickerList}>
          {threads.map((thread) => (
            <li key={thread.slug}>
              <button
                type="button"
                className={styles.pickerRow}
                onClick={() => onPick(thread.slug)}
              >
                {thread.name}
              </button>
            </li>
          ))}
        </ul>
        {creating ? (
          <NewThreadForm onCreate={onCreate} onCancel={() => setCreating(false)} />
        ) : (
          <div className={styles.formActions}>
            <Button type="button" variant="ghost" onClick={onCancel}>
              {t("history.cancel")}
            </Button>
            <Button type="button" variant="secondary" onClick={() => setCreating(true)}>
              {t("history.newThreadEllipsis")}
            </Button>
          </div>
        )}
      </div>
    </div>
  );
}

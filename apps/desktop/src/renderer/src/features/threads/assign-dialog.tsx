import { useState } from "react";
import { useTranslations } from "@invisible-assistant/i18n";
import type { MeetingThread, SessionSummary } from "@shared/types";
import { Button } from "@renderer/ui/button";
import { TextField } from "@renderer/ui/text-field";
import styles from "./threads.module.css";

/** The value "Not in a thread" takes in the picker. */
const NONE = "none";
const NEW = "new";

export interface AssignDialogProps {
  call: SessionSummary;
  threads: readonly MeetingThread[];
  /** Thread id → its call count, for each row's meta line. */
  callCounts: ReadonlyMap<string, number>;
  onClose: () => void;
  /** After main accepted the change: where the call now is. */
  onAssigned: (threadId: string | null) => void;
}

/**
 * "Add to thread…" (Claude Design "App 1 Home v2", spec §3): pick an existing
 * thread or name a new one, then confirm. For a call already in a thread the
 * same dialog moves it or takes it out ("Not in a thread"); main refuses
 * either while the thread's memory cites the call, and the refusal is shown
 * here as main worded it.
 *
 * Assignment changes membership only: the call keeps its date, profile and
 * settings, and nothing is accepted into thread memory.
 */
export function AssignDialog({
  call,
  threads,
  callCounts,
  onClose,
  onAssigned,
}: AssignDialogProps) {
  const t = useTranslations();
  const current = call.threadId ?? null;
  const [pick, setPick] = useState<string>(
    () => threads.find((thread) => thread.id !== current)?.id ?? NEW,
  );
  const [newName, setNewName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const others = threads.filter((thread) => thread.id !== current);
  const pickedThread = threads.find((thread) => thread.id === pick);
  const canConfirm = !busy && (pick !== NEW || newName.trim() !== "");

  const confirm = async (): Promise<void> => {
    if (!canConfirm) return;
    setBusy(true);
    setError(null);
    try {
      let threadId: string | null = pick === NONE ? null : pick;
      if (pick === NEW) {
        // A new thread remembers the help this call used as its default.
        const created = await window.api.meetingThreads.create({
          name: newName,
          defaultProfileSlug: call.profileSlug,
        });
        if (!created.ok) {
          setError(created.error.message);
          return;
        }
        threadId = created.value.id;
      }
      const result = await window.api.meetingThreads.assignSession(call.sessionId, threadId);
      if (!result.ok) {
        setError(result.error.message);
        return;
      }
      onAssigned(threadId);
    } finally {
      setBusy(false);
    }
  };

  const confirmLabel =
    pick === NONE
      ? t("threads.removeFromThread")
      : pickedThread
        ? t("threads.addToNamed", { name: pickedThread.name })
        : t("threads.addToThreadConfirm");

  return (
    <div className={styles.overlay} role="presentation" onClick={onClose}>
      <div
        className={styles.dialog}
        role="dialog"
        aria-modal="true"
        aria-labelledby="assign-dialog-title"
        onClick={(event) => event.stopPropagation()}
      >
        <h3 id="assign-dialog-title" className={styles.dialogTitle}>
          {current ? t("threads.moveTitle") : t("threads.addTitle")}
        </h3>
        <p className={styles.dialogDescription}>{t("threads.assignDescription")}</p>
        <div className={styles.choices} role="radiogroup" aria-label={t("threads.addTitle")}>
          {others.map((thread) => (
            <label key={thread.id} className={styles.choice}>
              <input
                type="radio"
                name="assign-thread"
                value={thread.id}
                checked={pick === thread.id}
                onChange={() => setPick(thread.id)}
              />
              <span className={styles.choiceText}>
                <span className={styles.choiceName}>{thread.name}</span>
                <span className={styles.choiceMeta}>
                  {t("threads.callCount", { count: callCounts.get(thread.id) ?? 0 })}
                </span>
              </span>
            </label>
          ))}
          <label className={styles.choice}>
            <input
              type="radio"
              name="assign-thread"
              value={NEW}
              checked={pick === NEW}
              onChange={() => setPick(NEW)}
            />
            <span className={styles.choiceText}>
              <span className={styles.choiceName}>{t("threads.newThread")}</span>
            </span>
          </label>
          {current && (
            <label className={styles.choice}>
              <input
                type="radio"
                name="assign-thread"
                value={NONE}
                checked={pick === NONE}
                onChange={() => setPick(NONE)}
              />
              <span className={styles.choiceText}>
                <span className={styles.choiceName}>{t("threads.notInThread")}</span>
              </span>
            </label>
          )}
        </div>
        {pick === NEW && (
          <TextField
            className={styles.dialogInput}
            aria-label={t("threads.newThreadName")}
            placeholder={t("threads.newThreadName")}
            value={newName}
            autoFocus
            onChange={(event) => setNewName(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") void confirm();
            }}
          />
        )}
        {error && (
          <p className={styles.error} role="alert">
            {error}
          </p>
        )}
        <div className={styles.dialogActions}>
          <Button type="button" variant="secondary" onClick={onClose}>
            {t("threads.cancel")}
          </Button>
          <Button
            type="button"
            variant="primary"
            disabled={!canConfirm}
            onClick={() => void confirm()}
          >
            {confirmLabel}
          </Button>
        </div>
      </div>
    </div>
  );
}

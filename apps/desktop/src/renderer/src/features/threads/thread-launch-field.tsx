import { useTranslations } from "@invisible-assistant/i18n";
import type { MeetingThread } from "@shared/types";
import { Select } from "@renderer/ui/select";
import { TextField } from "@renderer/ui/text-field";
import styles from "./threads.module.css";

/** What the Thread select on Home holds. */
export type ThreadChoice =
  | { kind: "none" }
  | { kind: "existing"; threadId: string }
  | { kind: "new"; name: string };

export const NO_THREAD: ThreadChoice = { kind: "none" };

const NONE_VALUE = "";
const NEW_VALUE = "__new__";

export interface ThreadLaunchFieldProps {
  threads: readonly MeetingThread[];
  value: ThreadChoice;
  onChange: (next: ThreadChoice) => void;
  /** The profile chosen in Help, to say when it differs from the thread's usual help. */
  helpSlug: string | null;
  /** Profile slug → name, for the hint. */
  profileName: (slug: string | null) => string;
  disabled?: boolean;
}

/**
 * Home's Thread field in "Before you start" (Claude Design "App 1 Home v2",
 * spec §2): Not in a thread (the default), any thread, or New thread with
 * only a name. When the chosen help is not the thread's usual one, a hint
 * says the destination stays the thread. A preparation draft waiting in the
 * thread is shown, with where it goes at Start.
 */
export function ThreadLaunchField({
  threads,
  value,
  onChange,
  helpSlug,
  profileName,
  disabled,
}: ThreadLaunchFieldProps) {
  const t = useTranslations();
  const selected =
    value.kind === "existing" ? threads.find((thread) => thread.id === value.threadId) : undefined;
  const selectValue =
    value.kind === "new" ? NEW_VALUE : value.kind === "existing" ? value.threadId : NONE_VALUE;

  const hint =
    selected && selected.defaultProfileSlug !== helpSlug
      ? t("threads.usuallyUses", {
          help: profileName(selected.defaultProfileSlug),
          thread: selected.name,
        })
      : null;

  return (
    <div className={styles.field}>
      <label className={styles.fieldLabel} htmlFor="home-thread">
        {t("threads.thread")}
      </label>
      <Select
        id="home-thread"
        value={selectValue}
        disabled={disabled}
        onChange={(event) => {
          const next = event.target.value;
          if (next === NONE_VALUE) onChange(NO_THREAD);
          else if (next === NEW_VALUE) onChange({ kind: "new", name: "" });
          else onChange({ kind: "existing", threadId: next });
        }}
      >
        <option value={NONE_VALUE}>{t("threads.notInThread")}</option>
        {threads.map((thread) => (
          <option key={thread.id} value={thread.id}>
            {thread.name}
          </option>
        ))}
        <option value={NEW_VALUE}>{t("threads.newThread")}</option>
      </Select>
      {value.kind === "new" && (
        <>
          <TextField
            aria-label={t("threads.threadName")}
            placeholder={t("threads.threadName")}
            value={value.name}
            autoFocus
            onChange={(event) => onChange({ kind: "new", name: event.target.value })}
          />
          <p className={styles.fieldHint}>{t("threads.onlyNameNeeded")}</p>
        </>
      )}
      {hint && <p className={styles.fieldHint}>{hint}</p>}
      {selected && selected.preparation.trim() !== "" && (
        <div className={styles.prepPreview}>
          <span className={styles.cardKicker}>{t("threads.preparation")}</span>
          <p className={styles.prepPreviewText}>{selected.preparation}</p>
          <p className={styles.fieldHint}>{t("threads.preparationMovesAtStart")}</p>
        </div>
      )}
    </div>
  );
}

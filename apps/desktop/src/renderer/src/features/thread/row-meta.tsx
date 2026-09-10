import { formatClockTime } from "./format-clock-time";
import styles from "./row-meta.module.css";

export type RowAuthor = "me" | "them" | "assistant";

export interface RowMetaProps {
  /** Already-translated: every caller reads its own key (`thread.speakerMe`, `thread.speakerAssistant`, …). */
  label: string;
  author: RowAuthor;
  /**
   * The moment this row is attributed to, or `null` for a half of a row that
   * shares the other half's clock — an answer sits inside the same card as
   * the question it answers, and stamping it a second time would claim a
   * second moment the event does not record.
   */
  at?: number | null;
  locale?: string;
}

/**
 * `ME · 01:26 PM` — one line saying who a thread row is from.
 *
 * Every row kind carries one now. A screenshot used to render as a bare image
 * between two turns, with nothing saying a person took it, and an answer as
 * text with nothing saying the model wrote it; the transcript read as though
 * both had simply appeared.
 */
export function RowMeta({ label, author, at = null, locale = "en" }: RowMetaProps) {
  return (
    <span className={styles.meta}>
      <span className={styles.label} data-author={author}>
        {label}
      </span>
      {at !== null && (
        <>
          <span className={styles.separator} aria-hidden="true">
            ·
          </span>
          <time className={styles.time} dateTime={new Date(at).toISOString()}>
            {formatClockTime(locale, at)}
          </time>
        </>
      )}
    </span>
  );
}

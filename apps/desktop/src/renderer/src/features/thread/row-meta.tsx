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
  /** Palette slot for a resolved speaker's colour dot (ADR-0096). */
  colorIndex?: number;
  /** The physical channel badge (`Me` / `Them`) shown beside a numbered voice. */
  channelPrefix?: string;
  /** When given, the label is a button that opens the inline rename popover. */
  onLabelClick?: () => void;
}

/**
 * `ME · 01:26 PM` — one line saying who a thread row is from.
 *
 * Every row kind carries one now. A screenshot used to render as a bare image
 * between two turns, with nothing saying a person took it, and an answer as
 * text with nothing saying the model wrote it; the transcript read as though
 * both had simply appeared.
 *
 * Resolved speakers (ADR-0096) add a colour dot and, for numbered voices, the
 * channel badge; with `onLabelClick` the label becomes an in-DOM button so the
 * rename popover never needs a native popup (ADR-0073). Without those props the
 * markup is exactly the read-only line it always was.
 */
export function RowMeta({
  label,
  author,
  at = null,
  locale = "en",
  colorIndex,
  channelPrefix,
  onLabelClick,
}: RowMetaProps) {
  const hasDot = colorIndex !== undefined;
  const slot = hasDot && Number.isFinite(colorIndex) ? ((Math.trunc(colorIndex) % 6) + 6) % 6 : 0;
  const hasPrefix = channelPrefix !== undefined && channelPrefix.length > 0;
  const labelText = (
    <span className={styles.label} data-author={author}>
      {label}
    </span>
  );
  const labelWithChrome =
    hasDot || hasPrefix ? (
      <>
        {hasDot && <span className={styles.dot} data-color-index={slot} aria-hidden="true" />}
        {hasPrefix && <span className={styles.channelPrefix}>{channelPrefix}</span>}
        {labelText}
      </>
    ) : (
      labelText
    );

  return (
    <span className={styles.meta}>
      {onLabelClick ? (
        <button
          type="button"
          className={styles.labelButton}
          onMouseDown={(event) => event.stopPropagation()}
          onClick={onLabelClick}
        >
          {labelWithChrome}
        </button>
      ) : hasDot || hasPrefix ? (
        <span className={styles.labelGroup}>{labelWithChrome}</span>
      ) : (
        labelText
      )}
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

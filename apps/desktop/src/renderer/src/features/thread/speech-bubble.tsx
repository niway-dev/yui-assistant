import { memo } from "react";
import { useTranslations } from "@invisible-assistant/i18n";
import type { SpeechThreadRow } from "@invisible-assistant/overlay-core/thread-view";
import { formatClockTime } from "./format-clock-time";
import { rowKey } from "./row-key";
import styles from "./speech-bubble.module.css";
import { useRenderCount } from "./use-render-count";

interface SpeechBubbleProps {
  row: SpeechThreadRow;
  /**
   * A prop, deliberately not `useLocale()`: a context subscription re-renders
   * on every change of the provider's value object, straight past the
   * value-based memo below. As a string prop it is compared like any other
   * field, and the thread reads it once for every bubble (`thread-view.tsx`).
   */
  locale: string;
}

/**
 * The `speech` row kind — a merged, channel-labelled turn (N5/D6: `them`/`me`
 * come from the physical audio source, never diarisation). The one
 * "non-fatal notice" the current event union actually carries — an
 * echo-flagged turn (D23) — renders inline here rather than as a synthetic
 * row kind of its own: `ThreadRow`'s union has no separate "notice" shape,
 * and this phase renders the existing projection, it does not redesign it.
 *
 * Every bubble carries its speaker label *and* the time the block started
 * (`docs/superpowers/specs/2026-09-09-thread-turn-boundaries-design.md`).
 * The label stays on continuation bubbles too, so a block identifies its
 * speaker on its own while scrolling, without relying on the colour of the
 * bar. The time is the block's start, not the moment of everything inside it;
 * a citation that needs the precise moment points at the event, not the row.
 */
function SpeechBubbleImpl({ row, locale }: SpeechBubbleProps) {
  const t = useTranslations();
  const renderCount = useRenderCount();

  return (
    <div
      className={styles.bubble}
      data-row-key={rowKey(row)}
      data-speaker={row.speaker}
      data-render-count={renderCount}
    >
      <span className={styles.meta}>
        <span className={styles.label}>
          {row.speaker === "me" ? t("thread.speakerMe") : t("thread.speakerThem")}
        </span>
        <span className={styles.separator} aria-hidden="true">
          ·
        </span>
        <time className={styles.time} dateTime={new Date(row.startedAt).toISOString()}>
          {formatClockTime(locale, row.startedAt)}
        </time>
      </span>
      <p className={styles.text}>{row.text}</p>
      {row.echo && (
        <span className={styles.echoNotice} role="note">
          {t("thread.echoNotice")}
        </span>
      )}
    </div>
  );
}

function areEqual(prev: SpeechBubbleProps, next: SpeechBubbleProps): boolean {
  return (
    prev.locale === next.locale &&
    prev.row.speaker === next.row.speaker &&
    prev.row.text === next.row.text &&
    prev.row.startedAt === next.row.startedAt &&
    prev.row.endedAt === next.row.endedAt &&
    Boolean(prev.row.echo) === Boolean(next.row.echo)
  );
}

/**
 * Memoized by *value*, not by the row object's identity — `projectThread`
 * (called fresh on every `events` change, see `thread-view.tsx`) allocates a
 * brand-new row array, and brand-new row objects, on every call, even for
 * rows whose content hasn't changed. Comparing fields directly lets a
 * long-finished bubble skip re-rendering when a *later*, unrelated event is
 * appended — see `use-render-count.ts`'s own doc comment and
 * `thread-view.performance.test.tsx`.
 */
export const SpeechBubble = memo(SpeechBubbleImpl, areEqual);

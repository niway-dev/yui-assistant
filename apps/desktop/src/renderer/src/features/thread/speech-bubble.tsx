import { memo } from "react";
import { useTranslations } from "@invisible-assistant/i18n";
import type { SpeechThreadRow } from "@invisible-assistant/overlay-core/thread-view";
import { rowKey } from "./row-key";
import styles from "./speech-bubble.module.css";
import { useRenderCount } from "./use-render-count";

interface SpeechBubbleProps {
  row: SpeechThreadRow;
}

/**
 * The `speech` row kind — a merged, channel-labelled turn (N5/D6: `them`/`me`
 * come from the physical audio source, never diarisation). The one
 * "non-fatal notice" the current event union actually carries — an
 * echo-flagged turn (D23) — renders inline here rather than as a synthetic
 * row kind of its own: `ThreadRow`'s union has no separate "notice" shape,
 * and this phase renders the existing projection, it does not redesign it.
 */
function SpeechBubbleImpl({ row }: SpeechBubbleProps) {
  const t = useTranslations();
  const renderCount = useRenderCount();

  return (
    <div
      className={styles.bubble}
      data-row-key={rowKey(row)}
      data-speaker={row.speaker}
      data-render-count={renderCount}
    >
      <span className={styles.label}>
        {row.speaker === "me" ? t("thread.speakerMe") : t("thread.speakerThem")}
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

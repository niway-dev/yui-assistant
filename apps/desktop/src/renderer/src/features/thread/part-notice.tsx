import { memo } from "react";
import { useLocale, useTranslations } from "@invisible-assistant/i18n";
import type { PartThreadRow } from "@invisible-assistant/overlay-core/thread-view";
import { formatClockTime } from "./format-clock-time";
import { rowKey } from "./row-key";
import styles from "./part-notice.module.css";

/**
 * The `part` row kind (ADR-0083): where a resumed call's next part begins,
 * in one muted line — "Part 2 · resumed 13:40" — like the gap notice, so the
 * hours between the parts are never read as one stretch of conversation.
 */
function PartNoticeImpl({ row }: { row: PartThreadRow }) {
  const t = useTranslations();
  const locale = useLocale();
  return (
    <div className={styles.part} data-row-key={rowKey(row)}>
      {t("thread.partResumed", { part: row.index + 1, time: formatClockTime(locale, row.t) })}
    </div>
  );
}

export const PartNotice = memo(
  PartNoticeImpl,
  (prev, next) => prev.row.t === next.row.t && prev.row.index === next.row.index,
);

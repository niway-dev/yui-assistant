import { memo } from "react";
import { useTranslations } from "@invisible-assistant/i18n";
import type { ChecklistThreadRow } from "@invisible-assistant/overlay-core/thread-view";
import { rowKey } from "./row-key";
import styles from "./checklist-notice.module.css";
import { useRenderCount } from "./use-render-count";

interface ChecklistNoticeProps {
  row: ChecklistThreadRow;
}

/**
 * The `checklist` row kind — a compact, non-fatal notice, not a full bubble.
 * `ChecklistEvent` (`session-context.ts`) carries only a stable, content-derived
 * `itemId` and a `status` string — nothing yet maps that id back to the
 * checklist item's own text (the Phase 6 entry, https://github.com/csdev19/invisible-assistant/blob/f1b179aa46f89f0cd79d9130a8aebabaea537553/docs/progress.md#phase-6--profiles-and-the-payload-contract: "the
 * checklist's ids referenced by anything... that is v2/D16's own explicit
 * future work"), so this renders exactly what the event carries rather than
 * inventing a lookup this phase has nothing to back it with.
 */
function ChecklistNoticeImpl({ row }: ChecklistNoticeProps) {
  const t = useTranslations();
  const renderCount = useRenderCount();

  return (
    <div className={styles.notice} data-row-key={rowKey(row)} data-render-count={renderCount}>
      <span className={styles.status}>{row.status}</span>
      <span className={styles.itemId}>{t("thread.checklistItem", { itemId: row.itemId })}</span>
    </div>
  );
}

function areEqual(prev: ChecklistNoticeProps, next: ChecklistNoticeProps): boolean {
  return (
    prev.row.itemId === next.row.itemId &&
    prev.row.status === next.row.status &&
    prev.row.t === next.row.t
  );
}

export const ChecklistNotice = memo(ChecklistNoticeImpl, areEqual);

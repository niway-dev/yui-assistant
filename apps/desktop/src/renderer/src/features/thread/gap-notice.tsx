import { memo } from "react";
import { useTranslations } from "@invisible-assistant/i18n";
import type { GapReason } from "@invisible-assistant/overlay-core/session-context";
import type { GapThreadRow } from "@invisible-assistant/overlay-core/thread-view";
import type { MessageKey } from "@invisible-assistant/i18n";
import { rowKey } from "./row-key";
import styles from "./gap-notice.module.css";
import { useRenderCount } from "./use-render-count";

interface GapNoticeProps {
  row: GapThreadRow;
}

const GAP_REASON_KEY: Record<GapReason, MessageKey> = {
  "queue-overflow": "thread.gapReason.queueOverflow",
  "decode-failed": "thread.gapReason.decodeFailed",
  "decode-timeout": "thread.gapReason.decodeTimeout",
  "engine-down": "thread.gapReason.engineDown",
  "input-lost": "thread.gapReason.inputLost",
  "context-stalled": "thread.gapReason.contextStalled",
  "session-closed": "thread.gapReason.sessionClosed",
  "mac-asleep": "thread.gapReason.macAsleep",
};

/**
 * The `gap` row kind (ADR-0037): audio that was never transcribed, said in
 * one muted line where it happened — "12 s of their audio not transcribed
 * (engine restarting)" — so a hole in the transcript is never read as
 * silence.
 */
function GapNoticeImpl({ row }: GapNoticeProps) {
  const t = useTranslations();
  const renderCount = useRenderCount();
  const seconds = Math.max(1, Math.round(row.durationMs / 1000));
  const cause = t(GAP_REASON_KEY[row.reason]);
  return (
    <div
      className={styles.gap}
      data-row-key={rowKey(row)}
      data-render-count={renderCount}
      data-reason={row.reason}
    >
      {row.channel === "mic"
        ? t("thread.gapMine", { seconds, cause })
        : t("thread.gapTheirs", { seconds, cause })}
    </div>
  );
}

function areEqual(prev: GapNoticeProps, next: GapNoticeProps): boolean {
  return (
    prev.row.t === next.row.t &&
    prev.row.channel === next.row.channel &&
    prev.row.durationMs === next.row.durationMs &&
    prev.row.reason === next.row.reason
  );
}

export const GapNotice = memo(GapNoticeImpl, areEqual);

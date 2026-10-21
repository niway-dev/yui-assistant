import { memo } from "react";
import { useTranslations } from "@invisible-assistant/i18n";
import { formatClock } from "@invisible-assistant/overlay-core/bounded-transcript";
import { recapLead } from "@invisible-assistant/overlay-core/recap";
import type { RecapThreadRow } from "@invisible-assistant/overlay-core/thread-view";
import { rowKey } from "./row-key";
import styles from "./recap-card.module.css";

/**
 * The thread's own `recap` row (spec 2026-09-11 §7): a compact card — lead
 * plus coverage window — inline where the recap happened. The full text
 * lives in the panel's Recaps tab (`recaps-tab.tsx`), not duplicated here;
 * this row is a marker that a recap landed at this point in the
 * conversation, not a second place to read it in full.
 */
function RecapCardImpl({ row }: { row: RecapThreadRow }) {
  const t = useTranslations();
  return (
    <div className={styles.card} data-testid="recap-card" data-row-key={rowKey(row)}>
      <p className={styles.lead}>{recapLead(row.text)}</p>
      <p className={styles.coverage}>
        {t("panel.recapCoverage", {
          start: formatClock(row.coverageStartMs),
          end: formatClock(row.coverageEndMs),
        })}
        {/* The model that wrote it: recaps run on their own engine
            (`recapReasoningMode`), not the session's Ask model. */}
        <span data-testid="recap-model"> · {row.modelId}</span>
      </p>
    </div>
  );
}

export const RecapCard = memo(RecapCardImpl);

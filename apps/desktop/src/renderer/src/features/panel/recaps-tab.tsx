import { useTranslations } from "@invisible-assistant/i18n";
import { formatClock } from "@invisible-assistant/overlay-core/bounded-transcript";
import { recapLead } from "@invisible-assistant/overlay-core/recap";
import { isRecapEvent } from "@invisible-assistant/overlay-core/session-context";
import { AnswerMarkdown } from "@renderer/features/thread/answer-markdown";
import type { SessionEvent } from "@shared/types";
import styles from "./recaps-tab.module.css";

export interface RecapsTabProps {
  events: readonly SessionEvent[];
}

/**
 * The panel's Recaps tab (spec 2026-09-11 §7): every `recap` event, newest
 * first, each a card showing its one-line lead and coverage window, with a
 * `<details>` disclosure for the full markdown underneath.
 *
 * Expanding a card is DOM only — this block's own load-bearing requirement:
 * `<details>`'s native open/close toggling never touches state here, never
 * re-reads events, and never calls the API. `recaps-tab.test.tsx` proves
 * this directly, by asserting no `recap.generate`/`ask.ask` call follows an
 * expand.
 */
export function RecapsTab({ events }: RecapsTabProps) {
  const t = useTranslations();

  const recaps = events
    .filter(isRecapEvent)
    .slice()
    .sort((a, b) => b.coverageEndMs - a.coverageEndMs);

  if (recaps.length === 0) {
    return <p className={styles.empty}>{t("panel.recapsEmpty")}</p>;
  }

  return (
    <ul className={styles.list} data-testid="recaps-list">
      {recaps.map((recap) => (
        <li key={recap.recapId} className={styles.row} data-testid="recaps-row">
          <p className={styles.lead}>{recapLead(recap.text)}</p>
          <p className={styles.coverage}>
            {t("panel.recapCoverage", {
              start: formatClock(recap.coverageStartMs),
              end: formatClock(recap.coverageEndMs),
            })}
          </p>
          <details>
            <summary className={styles.summary}>{t("panel.recapExpand")}</summary>
            <AnswerMarkdown text={recap.text} />
          </details>
        </li>
      ))}
    </ul>
  );
}

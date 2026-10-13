import { useTranslations } from "@invisible-assistant/i18n";
import { isAskEvent, isExplanationEvent } from "@invisible-assistant/overlay-core/session-context";
import { AnswerMarkdown } from "@renderer/features/thread/answer-markdown";
import { askRowLabelKey } from "@renderer/features/thread/ask-row-label";
import { ExplanationBlock } from "@renderer/features/thread/explanation-block";
import type { SessionEvent } from "@shared/types";
import styles from "./answers-tab.module.css";

export interface AnswersTabProps {
  events: readonly SessionEvent[];
}

/**
 * The panel's Answers tab: every `ask` event from the session, each showing
 * what was asked and what came back (spec "The panel — Answers"). This is
 * where a person looks once the thread has scrolled past the answer they
 * wanted — Thread already shows completed asks inline as they happen, but
 * nothing there lets someone find one again once it isn't the newest thing
 * on screen. A flat, chronological list is that "find it again" view; it is
 * not a second thread renderer, so it does not reuse `<ThreadView>`/`AskBubble`
 * wholesale (no focus ring, no screenshot attachment, no live-pending state
 * — every event here is already durable and complete).
 *
 * A no-text ask stores `question: null` on its durable event (`ask-session.ts`
 * records what was actually asked, which for this path is nothing) — labelled
 * here by the action that produced it via `askRowLabelKey`, the same helper
 * `AskBubble` uses for the same event, rather than the instruction main sent
 * the provider, which this component never sees at all.
 *
 * A row with `outcome` is a failed attempt, not an answer (composer cleanup
 * plan, PR 1) — excluded here exactly like the panel's own Answers badge
 * excludes it; the Thread tab is where a failed attempt shows. The one
 * exception is an interrupted answer, which carries text the person read: it
 * is listed with an "Interrupted" label (ADR-0032).
 */
export function AnswersTab({ events }: AnswersTabProps) {
  const t = useTranslations();

  const asks = events
    .filter(isAskEvent)
    // An interrupted answer is listed, labelled (ADR-0032); any other outcome is not an answer.
    .filter((event) => !event.outcome || event.outcome.kind === "interrupted")
    .slice()
    .sort((a, b) => a.t - b.t);

  // Keyed by `parentAskId` — the durable link an explanation carries back to
  // the answer it explains (`session-context.ts`'s `ExplanationEvent`).
  const explanations = new Map(events.filter(isExplanationEvent).map((e) => [e.parentAskId, e]));

  if (asks.length === 0) {
    return <p className={styles.empty}>{t("panel.answersEmpty")}</p>;
  }

  return (
    <ul className={styles.list} data-testid="answers-list">
      {asks.map((ask) => {
        const explanation = ask.askId ? explanations.get(ask.askId) : undefined;
        return (
          <li key={`ask-${ask.t}`} className={styles.row} data-testid="answers-row">
            <p className={styles.question}>{ask.question ?? t(askRowLabelKey(ask.action))}</p>
            <AnswerMarkdown text={ask.answer} />
            {ask.outcome?.kind === "interrupted" && (
              <p className={styles.interrupted}>{t("panel.answerInterrupted")}</p>
            )}
            {explanation && (
              <div className={styles.explanation} data-testid="explanation">
                <ExplanationBlock text={explanation.text} />
              </div>
            )}
          </li>
        );
      })}
    </ul>
  );
}

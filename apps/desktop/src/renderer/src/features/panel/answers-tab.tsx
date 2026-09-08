import { useTranslations } from "@invisible-assistant/i18n";
import { isAskEvent, type AskEvent } from "@invisible-assistant/overlay-core/session-context";
import type { SessionEvent } from "@shared/types";
import styles from "./answers-tab.module.css";

/**
 * Verbatim copy of `ASK_ABOUT_THE_CALL_INSTRUCTION`
 * (`src/main/ai/ask-session.ts`) — the exact text main substitutes into
 * `AskRequest.question` when the `askAboutTheCall` shortcut asks with
 * nothing typed. The durable `ask` event this tab reads carries no separate
 * "no text typed" flag — `AskEvent` (`packages/overlay-core/src/session-context.ts`)
 * is exactly `{ question, answer }` — so this instruction's exact text is
 * the only honest signal available for telling the two apart. Compared with
 * full string equality only, never a prefix/first-words check: a typed
 * question that happens to *open* with the same words (someone genuinely
 * asking "Answer the most recent question directed at me — but which one?")
 * is a real question this tab must still show, not swallow.
 *
 * The renderer cannot import this from `src/main/ai/ask-session.ts` — that
 * would cross the main/renderer process boundary this app never crosses —
 * so this is a deliberate, documented duplication rather than an oversight.
 * If that instruction's wording ever changes, this constant has to change
 * with it.
 */
const ASK_ABOUT_THE_CALL_INSTRUCTION =
  "Answer the most recent question directed at me in this conversation, using my material. " +
  "If nobody has asked me anything, say so in one line rather than inventing a question.";

/** True for an ask nobody typed a question into — `question` is main's own instruction, not a person's words. */
function isNoTextAsk(event: AskEvent): boolean {
  return event.question === ASK_ABOUT_THE_CALL_INSTRUCTION;
}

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
 * A no-text ask (the `askAboutTheCall` shortcut) is labelled
 * {@link isNoTextAsk} rather than shown: the person never typed the
 * instruction stored in its `question` field, and displaying it back to them
 * would read as the app talking to itself.
 */
export function AnswersTab({ events }: AnswersTabProps) {
  const t = useTranslations();

  const asks = events
    .filter(isAskEvent)
    .slice()
    .sort((a, b) => a.t - b.t);

  if (asks.length === 0) {
    return <p className={styles.empty}>{t("panel.answersEmpty")}</p>;
  }

  return (
    <ul className={styles.list} data-testid="answers-list">
      {asks.map((ask) => (
        <li key={`ask-${ask.t}`} className={styles.row} data-testid="answers-row">
          <p className={styles.question}>
            {isNoTextAsk(ask) ? t("panel.aboutTheCall") : ask.question}
          </p>
          <p className={styles.answer}>{ask.answer}</p>
        </li>
      ))}
    </ul>
  );
}

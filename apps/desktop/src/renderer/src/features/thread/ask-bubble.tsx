import { memo } from "react";
import { useTranslations } from "@invisible-assistant/i18n";
import type { AskThreadRow } from "@invisible-assistant/overlay-core/thread-view";
import { Button } from "@renderer/ui/button";
import { AnswerMarkdown } from "./answer-markdown";
import { askRowLabelKey } from "./ask-row-label";
import { ExplanationBlock } from "./explanation-block";
import { rowKey } from "./row-key";
import { RowMeta } from "./row-meta";
import { ScreenshotImage } from "./screenshot-image";
import { SourceBadges } from "./source-badges";
import styles from "./ask-bubble.module.css";
import { useRenderCount } from "./use-render-count";

interface AskBubbleProps {
  row: AskThreadRow;
  /** Whether this is the bubble `previousAnswer`/`nextAnswer` currently points at. */
  focused: boolean;
  /** A prop rather than `useLocale()`, for the reason `speech-bubble.tsx` gives. */
  locale: string;
  /** Requests the additional reasoning behind this row's answer (spec 2026-09-11 §5.2). Absent when nothing above owns an `explain` ask (e.g. the History detail view, or a session with no `useAsk` instance to run it through). */
  onExplain?: (askId: string) => void;
  /**
   * The provisional explanation text for *this* row while one streams —
   * `undefined` means no explain is in flight for this row at all,
   * `null`/`""` means it is in flight with no text yet (renders the pending
   * line), and a non-empty string is the text streamed so far.
   */
  pendingExplanation?: string | null;
  /**
   * `true` when this row's own explain run just ended in `error`/`refused`.
   * Rendered in the same slot the pending line uses, so the person sees the
   * failure on the answer it belongs to rather than only in the composer's
   * generic error banner — which stays visible too, but carries no link back
   * to which row it was about. The control stays hidden while this is
   * `true`, and returns once the caller clears it, so a retry is possible.
   */
  explanationFailed?: boolean;
  /**
   * The specific failure message (e.g. `SCREENSHOT_UNAVAILABLE`'s text) when
   * `explanationFailed` is `true`. Rendered in the same slot in place of the
   * generic `thread.explainUnavailable` — the specific message is what
   * actually explains why, and the generic one is what nobody sees once
   * they've scrolled away from the composer's own banner. Falls back to the
   * generic string when absent (e.g. a `refused` explain, whose reason is
   * not meant for this slot).
   */
  explanationFailedMessage?: string | null;
}

/**
 * The `ask` row kind — a question plus its answer. `AskEvent.answer` is a
 * required `string` in the event union (`session-context.ts`); there is no
 * separate "pending" variant yet, because there is no real Ask flow yet
 * (Phase 8 builds it). This component treats an empty string as "pending"
 * and anything else as "completed" — a renderer-side reading of the
 * existing field, not a change to the projection or the event shape. Only
 * *completed* asks are ever navigable (`thread-view.tsx`'s
 * `focusPreviousAnswer`/`focusNextAnswer`), matching that same distinction.
 */
function AskBubbleImpl({
  row,
  focused,
  locale,
  onExplain,
  pendingExplanation,
  explanationFailed,
  explanationFailedMessage,
}: AskBubbleProps) {
  const t = useTranslations();
  const renderCount = useRenderCount();
  const isCompleted = row.answer.length > 0;

  const classes = [styles.card, focused && styles.focused].filter(Boolean).join(" ");

  // `row.question === null` is a no-text ask (`AskEvent.question`,
  // `ask-session.ts`) — the person never typed anything, so there is no
  // question text to show; the row is labelled by the action that produced
  // it instead, via the same `askRowLabelKey` helper the Answers tab uses
  // for the same event.
  const questionText = row.question ?? t(askRowLabelKey(row.action));

  return (
    <div
      className={classes}
      data-row-key={rowKey(row)}
      data-completed={isCompleted}
      data-focused={focused}
      data-render-count={renderCount}
    >
      <RowMeta label={t("thread.speakerMe")} author="me" at={row.t} locale={locale} />
      <p className={styles.question}>{questionText}</p>
      {row.attachedScreenshot && (
        <ScreenshotImage imageRef={row.attachedScreenshot.imageRef} compact />
      )}
      {/* No clock on this half: `AskEvent` records one moment for the whole
          exchange (`session-context.ts`), and stamping the answer with the
          question's time would claim a second one the event never captured. */}
      <RowMeta label={t("thread.speakerAssistant")} author="assistant" />
      {isCompleted ? (
        <AnswerMarkdown text={row.answer} />
      ) : (
        <p className={styles.pending}>{t("thread.answerPending")}</p>
      )}
      {/* Only under a finished answer: while one is still streaming there is
          no request to report on, and a badge that appeared before the
          material had been sent would be a promise rather than a record. */}
      {isCompleted && <SourceBadges row={row} />}
      {isCompleted &&
        (row.explanation || pendingExplanation !== undefined || explanationFailed) && (
          <div className={styles.explanation} data-testid="explanation">
            {row.explanation ? (
              <ExplanationBlock text={row.explanation.text} />
            ) : explanationFailed ? (
              <p className={styles.pending}>
                {explanationFailedMessage || t("thread.explainUnavailable")}
              </p>
            ) : pendingExplanation ? (
              <ExplanationBlock text={pendingExplanation} />
            ) : (
              <p className={styles.pending}>{t("thread.explanationPending")}</p>
            )}
          </div>
        )}
      {isCompleted &&
        onExplain &&
        row.askId &&
        row.evidenceRef &&
        row.action !== "explain" &&
        !row.explanation &&
        pendingExplanation === undefined &&
        !explanationFailed && (
          <Button
            type="button"
            variant="ghost"
            className={styles.explainButton}
            onClick={() => onExplain(row.askId!)}
          >
            {t("thread.explainSolution")}
          </Button>
        )}
    </div>
  );
}

function areEqual(prev: AskBubbleProps, next: AskBubbleProps): boolean {
  return (
    prev.locale === next.locale &&
    prev.row.question === next.row.question &&
    prev.row.answer === next.row.answer &&
    prev.row.t === next.row.t &&
    prev.row.attachedScreenshot?.imageRef === next.row.attachedScreenshot?.imageRef &&
    prev.row.mode === next.row.mode &&
    prev.row.action === next.row.action &&
    prev.row.sources === next.row.sources &&
    prev.row.evidenceRef === next.row.evidenceRef &&
    prev.row.explanation === next.row.explanation &&
    prev.row.askId === next.row.askId &&
    prev.onExplain === next.onExplain &&
    prev.pendingExplanation === next.pendingExplanation &&
    prev.explanationFailed === next.explanationFailed &&
    prev.explanationFailedMessage === next.explanationFailedMessage &&
    prev.focused === next.focused
  );
}

export const AskBubble = memo(AskBubbleImpl, areEqual);

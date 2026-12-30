import { memo } from "react";
import { useTranslations } from "@invisible-assistant/i18n";
import type { AskOutcomePhase } from "@invisible-assistant/overlay-core/session-context";
import type { AskThreadRow } from "@invisible-assistant/overlay-core/thread-view";
import { FreeSessionsRefusal } from "@renderer/features/free-sessions/free-sessions-refusal";
import { Button } from "@renderer/ui/button";
import { YuiFace } from "@renderer/ui/yui-face";
import type { AskPendingDecision } from "@shared/types/ask";
import type { FreeSessionsRefusal as FreeSessionsRefusalCode } from "@shared/types";
import { AnswerMarkdown } from "./answer-markdown";
import { askRowLabelKey } from "./ask-row-label";
import { ExplanationBlock } from "./explanation-block";
import { rowKey } from "./row-key";
import { RowMeta } from "./row-meta";
import { ScreenshotImage } from "./screenshot-image";
import { SourceBadges } from "./source-badges";
import styles from "./ask-bubble.module.css";
import { useRenderCount } from "./use-render-count";

/** `AskOutcomePhase` -> the i18n key naming its stage line — see `thread.outcomeStage` in the message catalog. */
const OUTCOME_STAGE_KEY = {
  capture: "thread.outcomeStage.capture",
  request: "thread.outcomeStage.request",
  answer: "thread.outcomeStage.answer",
  save: "thread.outcomeStage.save",
} as const satisfies Record<AskOutcomePhase, string>;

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
  /** The free-sessions code of a refused explanation, so the row picks its copy and sign-in action by code. */
  explanationFailedCode?: FreeSessionsRefusalCode | null;
  /**
   * Ends this row's own in-flight ask — only ever passed for the composer's
   * synthesized pending row (`thread-tab.tsx`), never for a durable one.
   * Rendered under "Waiting for an answer…" (composer cleanup plan, PR 1).
   */
  onCancel?: () => void;
  /** Answers this row's own pending-speech decision — pending row only, mirroring `onCancel`. */
  onResolvePending?: (decision: AskPendingDecision) => void;
  /** `true` while a tool call is in flight and no terminal has arrived yet — pending row only. */
  searching?: boolean;
  /** The pending-speech decision to offer (wait / answer now / cancel) — pending row only, absent otherwise. */
  decision?: { pendingSegments: number; reason: string };
  /** A settled answer whose durable row could not be written — pending row only. */
  unsaved?: boolean;
}

/** The line under an interrupted answer, by cause (ADR-0032). */
const INTERRUPTED_KEY = {
  user: "thread.outcomeInterruptedUser",
  "session-closed": "thread.outcomeInterruptedSessionClosed",
  timeout: "thread.outcomeInterruptedTimeout",
  error: "thread.outcomeInterruptedError",
} as const;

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
  explanationFailedCode = null,
  onCancel,
  onResolvePending,
  searching,
  decision,
  unsaved,
}: AskBubbleProps) {
  const t = useTranslations();
  const renderCount = useRenderCount();
  // A row with `outcome` is never a completed answer — an interrupted one
  // carries text, so text alone does not make an answer (ADR-0032).
  const isOutcome = row.outcome !== undefined;
  const isCompleted = row.answer.length > 0 && !isOutcome;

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
      {row.outcome?.kind === "interrupted" ? (
        // Kept text that stopped short (ADR-0032): rendered like an answer,
        // labelled with why it stopped; no badges, no Explain, not navigable.
        <div data-testid="ask-interrupted">
          <AnswerMarkdown text={row.answer} />
          <p className={`${styles.pending} ${styles.faceRow}`}>
            <YuiFace state="failed" size={20} />
            {t(INTERRUPTED_KEY[row.outcome.cause ?? "error"])}
          </p>
        </div>
      ) : isOutcome ? (
        // No badges, no Explain, not navigable (`isCompleted` is already
        // `false` here) — a failed attempt is a status report, not an
        // answer (composer cleanup plan, PR 1, decision 4: human message on
        // the row, technical detail in the JSONL log only).
        <div className={styles.outcome} data-testid="ask-outcome">
          {row.outcome!.kind === "refused" && row.outcome!.code ? (
            <FreeSessionsRefusal code={row.outcome!.code} />
          ) : (
            <p className={`${styles.pending} ${styles.faceRow}`}>
              <YuiFace state="failed" size={20} />
              {row.outcome!.kind === "refused"
                ? t("thread.outcomeRefused", { reason: row.outcome!.message ?? "" })
                : row.outcome!.kind === "cancelled"
                  ? t("thread.outcomeCancelled")
                  : t("thread.outcomeError")}
            </p>
          )}
          <p className={styles.outcomeStage}>{t(OUTCOME_STAGE_KEY[row.outcome!.phase])}</p>
        </div>
      ) : isCompleted ? (
        <>
          <AnswerMarkdown text={row.answer} />
          {/* Kept and shown as an answer (ADR-0034 D3): what arrived is
              useful, but the person should know it stops short. */}
          {row.finishReason === "length" && (
            <p className={styles.outcomeStage}>{t("thread.answerCutOff")}</p>
          )}
          {/* The model that actually answered, from the saved event — after a
              fallback (ADR-0034) that is not the one that was requested. */}
          {row.modelId && (
            <p
              className={styles.answerModel}
              data-fallback={row.requestedModelId ? "true" : undefined}
              data-testid="ask-answer-model"
            >
              {row.requestedModelId
                ? t("thread.answeredByFallback", {
                    model: row.modelId,
                    requested: row.requestedModelId,
                  })
                : t("thread.answeredBy", { model: row.modelId })}
            </p>
          )}
          {unsaved && <p className={styles.outcomeStage}>{t("thread.answerNotSaved")}</p>}
          {/* Stop while the answer is still streaming: only the live pending
              row is given `onCancel` (`thread-tab.tsx`). */}
          {onCancel && (
            <Button
              type="button"
              variant="secondary"
              className={styles.cancelButton}
              onClick={onCancel}
            >
              {t("ask.stopRun")}
            </Button>
          )}
        </>
      ) : (
        <>
          <p className={`${styles.pending} ${styles.faceRow}`} role="status">
            <YuiFace state="thinking" size={20} />
            <span className={styles.thinkingText}>{t("thread.answerPending")}</span>
          </p>
          {searching && <p className={styles.pending}>{t("ask.toolCallNotice")}</p>}
          {decision ? (
            <div className={styles.decision} role="group" aria-label={t("ask.modeLabel")}>
              <Button type="button" variant="secondary" onClick={() => onResolvePending?.("wait")}>
                {t("ask.keepWaiting")}
              </Button>
              <Button type="button" variant="primary" onClick={() => onResolvePending?.("proceed")}>
                {t("ask.answerNow")}
              </Button>
              <Button
                type="button"
                variant="secondary"
                onClick={() => onResolvePending?.("cancel")}
              >
                {t("ask.cancel")}
              </Button>
            </div>
          ) : (
            onCancel && (
              <Button
                type="button"
                variant="secondary"
                className={styles.cancelButton}
                onClick={onCancel}
              >
                {t("ask.cancelRun")}
              </Button>
            )
          )}
        </>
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
              explanationFailedCode ? (
                <FreeSessionsRefusal code={explanationFailedCode} />
              ) : (
                <p className={styles.pending}>
                  {explanationFailedMessage || t("thread.explainUnavailable")}
                </p>
              )
            ) : pendingExplanation ? (
              <ExplanationBlock text={pendingExplanation} />
            ) : (
              // Same "still working" row as a pending answer: an explanation
              // thinks at `medium` and can be silent for tens of seconds.
              <p className={`${styles.pending} ${styles.faceRow}`} role="status">
                <YuiFace state="thinking" size={20} />
                <span className={styles.thinkingText}>{t("thread.explanationPending")}</span>
              </p>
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
    prev.row.outcome === next.row.outcome &&
    prev.row.finishReason === next.row.finishReason &&
    prev.row.modelId === next.row.modelId &&
    prev.row.requestedModelId === next.row.requestedModelId &&
    prev.unsaved === next.unsaved &&
    prev.onExplain === next.onExplain &&
    prev.pendingExplanation === next.pendingExplanation &&
    prev.explanationFailed === next.explanationFailed &&
    prev.explanationFailedMessage === next.explanationFailedMessage &&
    prev.explanationFailedCode === next.explanationFailedCode &&
    prev.onCancel === next.onCancel &&
    prev.onResolvePending === next.onResolvePending &&
    prev.searching === next.searching &&
    prev.decision?.pendingSegments === next.decision?.pendingSegments &&
    prev.decision?.reason === next.decision?.reason &&
    prev.focused === next.focused
  );
}

export const AskBubble = memo(AskBubbleImpl, areEqual);

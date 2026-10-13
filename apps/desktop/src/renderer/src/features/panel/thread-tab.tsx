import { useEffect, useRef } from "react";
import { useLocale, useTranslations } from "@invisible-assistant/i18n";
import type { PendingAsk } from "@renderer/features/ask/ask-panel";
import { EngineStatusLine } from "@renderer/features/thread/engine-status-line";
import { formatClockTime } from "@renderer/features/thread/format-clock-time";
import { ThreadView, type ThreadViewHandle } from "@renderer/features/thread/thread-view";
import type { AskPendingDecision } from "@shared/types/ask";
import type { SessionEvent } from "@shared/types";
import styles from "./panel.module.css";

/**
 * The panel's Thread tab: what was said, what was asked and what the
 * checklist noticed, as it happens (spec "The panel — Thread").
 *
 * The rows are `<ThreadView>`'s, unchanged — the same component the History
 * detail view renders, so a stored session and this live one still go
 * through one renderer (`thread-view.tsx`'s own doc comment, and
 * `thread-view.equivalence.test.tsx`). What this tab adds is
 * the two things that only make sense while a call is running: where the
 * session began, and what the engine is doing right now.
 *
 * The engine status line sits above the divider, at the very top of the tab:
 * a person who wonders whether any of this is working looks here first (spec
 * "The panel"). The divider belongs to the thread beneath it.
 *
 * The `thread:navigate` subscription lives here because main broadcasts only
 * which action fired (it has no DOM to scroll), and the mounted thread is
 * what answers it. This is the app's one subscriber now that the old shell's
 * live thread is gone.
 */
export function ThreadTab({
  events,
  sessionStartedAt,
  pendingAsk,
  onExplain,
  pendingExplanation,
  failedExplainParentAskId,
  failedExplainMessage,
  onCancelPending,
  onResolvePending,
}: {
  events: readonly SessionEvent[];
  /** `CurrentSession.startedAt` — main's own timestamp, never one this window invents. */
  sessionStartedAt: number | null;
  /**
   * The in-flight exchange, rendered as an ordinary row so the question and
   * the answer arriving under it read the same as every completed one. It is
   * renderer-only: the durable event replaces it through the normal IPC
   * broadcast, and it carries no `mode`, so no source badge claims anything
   * about a request that has not finished.
   *
   * Not synthesized when `action === "explain"` — an explanation is not a
   * row of its own, it renders under its parent answer via
   * `pendingExplanation` instead.
   */
  pendingAsk?: (PendingAsk & { t: number }) | null;
  /** Forwarded to `ThreadView` — see its own doc comment. */
  onExplain?: (askId: string) => void;
  pendingExplanation?: { parentAskId: string; text: string } | null;
  /** Which row's own explain run just failed, if any — forwarded to `ThreadView`. */
  failedExplainParentAskId?: string | null;
  /** The specific failure message for the row named above, if any — forwarded to `ThreadView`. */
  failedExplainMessage?: string | null;
  /** Ends the pending row's own in-flight ask — forwarded to `ThreadView`'s `pendingRowControls`. */
  onCancelPending?: () => void;
  /** Answers the pending row's own pending-speech decision — forwarded alongside `onCancelPending`. */
  onResolvePending?: (decision: AskPendingDecision) => void;
}) {
  const t = useTranslations();
  const locale = useLocale();
  const threadRef = useRef<ThreadViewHandle>(null);

  useEffect(
    () =>
      window.api.thread.onNavigate((action) => {
        switch (action) {
          case "previous-answer":
            threadRef.current?.focusPreviousAnswer();
            break;
          case "next-answer":
            threadRef.current?.focusNextAnswer();
            break;
          case "scroll-up":
            threadRef.current?.scrollBy("up");
            break;
          case "scroll-down":
            threadRef.current?.scrollBy("down");
            break;
        }
      }),
    [],
  );

  return (
    <div className={styles.threadTab}>
      <EngineStatusLine />
      {sessionStartedAt !== null && (
        <p className={styles.startedDivider} data-testid="panel-session-started">
          {t("panel.sessionStarted", { time: formatClockTime(locale, sessionStartedAt) })}
        </p>
      )}
      <ThreadView
        ref={threadRef}
        events={
          pendingAsk && pendingAsk.action !== "explain"
            ? [
                ...events,
                {
                  kind: "ask",
                  t: pendingAsk.t,
                  question: pendingAsk.question,
                  action: pendingAsk.action,
                  answer: pendingAsk.answer,
                  ...(pendingAsk.askId ? { askId: pendingAsk.askId } : {}),
                },
              ]
            : events
        }
        className={styles.threadScroll}
        onExplain={onExplain}
        pendingExplanation={pendingExplanation}
        failedExplainParentAskId={failedExplainParentAskId}
        failedExplainMessage={failedExplainMessage}
        pendingRowControls={
          pendingAsk && pendingAsk.action !== "explain"
            ? {
                t: pendingAsk.t,
                searching: pendingAsk.searching,
                decision: pendingAsk.decision,
                // Stop/Cancel only while the run is live; a settled row has
                // nothing left to stop.
                onCancel: pendingAsk.settled ? undefined : onCancelPending,
                unsaved: pendingAsk.unsaved,
                onResolvePending: onResolvePending,
              }
            : null
        }
      />
    </div>
  );
}

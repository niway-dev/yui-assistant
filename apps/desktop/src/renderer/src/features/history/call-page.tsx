import { useMemo, useState } from "react";
import { useTranslations } from "@invisible-assistant/i18n";
import { projectThread, type AskThreadRow } from "@invisible-assistant/overlay-core/thread-view";
import type { MeetingDto, ProfileSummaryDto, SessionSummary } from "@shared/types";
import { ConfirmDialog } from "@renderer/features/profiles/confirm-dialog";
import { AnswerMarkdown } from "@renderer/features/thread/answer-markdown";
import { askRowLabelKey } from "@renderer/features/thread/ask-row-label";
import { ExplanationBlock } from "@renderer/features/thread/explanation-block";
import { Button } from "@renderer/ui/button";
import { YuiFace } from "@renderer/ui/yui-face";
import type { CallProps } from "./call-props";
import { SummarySection, TranscriptSection, digestActionKey, digestStatusKey } from "./call-record";
import { useCallText } from "./call-text";
import styles from "./history.module.css";
import { RecapCard } from "@renderer/features/replay/recap-card";
import { ReplayPage } from "@renderer/features/replay/replay-page";
import { useContinueCall } from "./continue-call";
import { AddToThreadDialog } from "./thread-dialogs";
import { useSessionEvents } from "./use-session-history";

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * One call on its own page, in the History pane: the Call replay (back link,
 * title, meta line, actions, lanes, transport and the transcript panel), then
 * Summary (full width) beside-and-below Answers and the full record
 * (Transcript, closed by default: screenshots and Copy transcript). Each card scrolls inside itself, so a long call never makes
 * the page itself unmanageable. Answers are listed once, in their own card;
 * the Transcript card shows only what was said and seen.
 */
export function CallPage({
  call,
  backLabel,
  thread,
  threads,
  profiles,
  callProps,
  onBack,
}: {
  call: SessionSummary;
  /** Where "back" goes, named: the thread, or "Not in a thread". */
  backLabel: string;
  /** The thread the call is in, if any. */
  thread: MeetingDto | undefined;
  threads: readonly MeetingDto[];
  profiles: readonly ProfileSummaryDto[];
  callProps: CallProps;
  onBack: () => void;
}) {
  const t = useTranslations();
  const callText = useCallText(profiles);
  const { events, loading } = useSessionEvents(call.sessionId);
  const [picking, setPicking] = useState(false);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const { label, meta } = callText(call);
  const continueCall = useContinueCall(call, profiles);

  const asks = useMemo(
    () =>
      projectThread(events).filter(
        (row): row is AskThreadRow =>
          row.kind === "ask" &&
          // A failed attempt is not an answer; an interrupted one carries text that was read.
          (!row.outcome || row.outcome.kind === "interrupted"),
      ),
    [events],
  );
  const spoken = useMemo(
    () => events.filter((event) => event.kind !== "ask" && event.kind !== "explanation"),
    [events],
  );

  // Success leaves the page: the call has moved (or is gone), so the list is
  // what the person wants to see next.
  const run = async (action: () => Promise<unknown>): Promise<void> => {
    setError(null);
    try {
      await action();
      onBack();
    } catch (failure) {
      setError(t("history.actionFailed", { message: messageOf(failure) }));
    }
  };

  return (
    <ReplayPage
      call={call}
      events={events}
      title={label}
      backLabel={backLabel}
      onBack={onBack}
      meta={
        <p className={styles.callPageMeta}>
          <span className={styles.mono}>
            {t("history.callPageMeta", {
              meta,
              thread: thread ? thread.name : t("history.unassignedName"),
            })}
          </span>
          <span className={styles.badge}>{t(digestStatusKey(call.digest))}</span>
        </p>
      }
      actions={
        <>
          {continueCall.actions}
          {thread ? (
            <Button
              type="button"
              variant="secondary"
              onClick={() =>
                void run(() => window.api.session.assignMeeting([call.sessionId], null))
              }
            >
              {t("history.removeFromThread")}
            </Button>
          ) : (
            <Button type="button" variant="secondary" onClick={() => setPicking(true)}>
              {t("history.addToThread")}
            </Button>
          )}
          <Button type="button" variant="danger" onClick={() => setConfirmingDelete(true)}>
            {t("history.deleteCalls")}
          </Button>
        </>
      }
      notice={
        <>
          {error && (
            <p className={styles.digestError} role="alert">
              {error}
            </p>
          )}
          {continueCall.notice}
        </>
      }
    >
      <RecapCard sessionId={call.sessionId} startedAt={call.startedAt} />
      <div className={styles.callGrid}>
        <div className={styles.callGridWide}>
          <SummarySection
            collapsible
            call={call}
            actionKey={digestActionKey(call.digest)}
            busy={callProps.busy(call.sessionId)}
            onGenerateDigest={() => callProps.onGenerateDigest(call.sessionId)}
            onSummarizeAgain={() => callProps.onResummarize([call.sessionId])}
          />
        </div>

        <section
          className={`${styles.section} ${styles.scrollCard}`}
          aria-label={t("history.answersTitle")}
        >
          <div className={styles.sectionHead}>
            <h4 className={styles.sectionTitle}>{t("history.answersTitle")}</h4>
          </div>
          {loading ? (
            <p className={styles.loadingHint}>
              <YuiFace state="looking" size={28} />
              {t("history.loading")}
            </p>
          ) : asks.length === 0 ? (
            <p className={styles.sectionHint}>{t("history.answersEmpty")}</p>
          ) : (
            <ul className={styles.answerList}>
              {asks.map((ask) => (
                <li key={`ask-${ask.t}`} className={styles.answerItem}>
                  <p className={styles.answerQuestion}>
                    {ask.question ?? t(askRowLabelKey(ask.action))}
                  </p>
                  <AnswerMarkdown text={ask.answer} />
                  {ask.outcome?.kind === "interrupted" && (
                    <p className={styles.sectionHint}>{t("panel.answerInterrupted")}</p>
                  )}
                  {ask.explanation && <ExplanationBlock text={ask.explanation.text} />}
                </li>
              ))}
            </ul>
          )}
        </section>

        <TranscriptSection
          sessionId={call.sessionId}
          events={events}
          shown={spoken}
          loading={loading}
          collapsible
        />
      </div>

      {picking && (
        <AddToThreadDialog
          threads={threads}
          onCancel={() => setPicking(false)}
          onPick={(slug) => {
            setPicking(false);
            void run(() => window.api.session.assignMeeting([call.sessionId], slug));
          }}
          onCreate={(name) => {
            setPicking(false);
            void run(async () => {
              const meeting = await window.api.meetings.create(name);
              await window.api.session.assignMeeting([call.sessionId], meeting.slug);
            });
          }}
        />
      )}
      {continueCall.dialog}
      {confirmingDelete && (
        <ConfirmDialog
          title={t("history.deleteCallsTitle", { count: 1 })}
          description={t("history.deleteCallsBody")}
          confirmLabel={t("history.deleteConfirm")}
          onCancel={() => setConfirmingDelete(false)}
          onConfirm={() => {
            setConfirmingDelete(false);
            void run(() => window.api.session.delete([call.sessionId]));
          }}
        />
      )}
    </ReplayPage>
  );
}

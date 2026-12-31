import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslations } from "@invisible-assistant/i18n";
import {
  digestAwaitsRetry,
  type FreeSessionsRefusal,
  type RedigestFailedResult,
} from "@shared/types";
import { handleFreeSessionsRefusal } from "@renderer/features/free-sessions/gate-store";
import { FreeSessionsRefusal as FreeSessionsRefusalView } from "@renderer/features/free-sessions/free-sessions-refusal";
import { useProfiles } from "@renderer/features/profiles/use-profiles";
import { Button } from "@renderer/ui/button";
import { YuiFace } from "@renderer/ui/yui-face";
import { groupSessionsByMeeting } from "./group-sessions";
import styles from "./history.module.css";
import { NewThreadForm } from "./thread-dialogs";
import { CallPage } from "./call-page";
import { ThreadDetail } from "./thread-detail";
import { UnassignedView } from "./unassigned-view";
import { useMeetings } from "./use-meetings";
import { useSessionHistory } from "./use-session-history";

/** What the right pane shows: one thread, or the calls in no thread. */
type Selection = { kind: "thread"; slug: string } | { kind: "unassigned" };

export interface HistoryPageProps {
  /** A call to open on arrival, with its group. Read once, at mount. */
  initialSessionId?: string | null;
}

/**
 * History, by thread (ADR-0050).
 *
 * Left: the threads and "Not in a thread". Right: the selected group. A
 * thread is a grouping only: it has a name and its calls, and gives Yui no
 * memory. A call opens on its own page in the right pane (back link returns
 * to the list); its transcript uses the same `<ThreadView>` projection the
 * live view uses — not a second rendering path.
 */
export function HistoryPage({ initialSessionId = null }: HistoryPageProps = {}) {
  const t = useTranslations();
  const { sessions, loading, refresh } = useSessionHistory();
  const { meetings, loaded: meetingsLoaded } = useMeetings();
  const { profiles } = useProfiles();
  const grouped = useMemo(() => groupSessionsByMeeting(sessions, meetings), [sessions, meetings]);

  const [selection, setSelection] = useState<Selection | null>(null);
  const [openCallId, setOpenCallId] = useState<string | null>(initialSessionId);
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);
  const [generating, setGenerating] = useState(false);
  /** A hard (`trial-exhausted`) refusal from a manual History action; sign-in refusals open the gate instead. */
  const [refusal, setRefusal] = useState<FreeSessionsRefusal | null>(null);
  // The ids a bulk re-digest queued and that have not reported back yet —
  // `session.redigestFailed()` resolves instantly (D24: never wait on a
  // model call), so this is what "a bulk run is in progress" means here.
  // Each `digest-finished` broadcast retires its id; the button comes back
  // once the set is empty.
  const [bulkQueue, setBulkQueue] = useState<readonly string[]>([]);
  const [bulkTotal, setBulkTotal] = useState(0);
  // Ids whose `digest-finished` arrived while the redigest request was still
  // awaiting its reply (a fast or already-gone session can finish first); the
  // reply then drops them from the queue instead of waiting for ever.
  const finishedDuringRequest = useRef<Set<string>>(new Set());

  useEffect(
    () =>
      window.api.session.onDigestFinished(({ sessionId }) => {
        finishedDuringRequest.current.add(sessionId);
        setBulkQueue((queue) => queue.filter((id) => id !== sessionId));
      }),
    [],
  );

  // Opening History resumes recaps a quit or a missing model left pending (ADR-0082).
  useEffect(() => {
    void window.api.callRecap.ensure().catch(() => {});
  }, []);

  // First selection, once both lists are in: the group holding the named
  // call, else "Not in a thread" if it has calls, else the first thread.
  const ready = meetingsLoaded && !loading;
  useEffect(() => {
    if (selection !== null || !ready) return;
    const named = initialSessionId
      ? sessions.find((session) => session.sessionId === initialSessionId)
      : undefined;
    const home = named
      ? grouped.threads.find((thread) =>
          thread.calls.some((call) => call.sessionId === named.sessionId),
        )
      : undefined;
    if (home) setSelection({ kind: "thread", slug: home.slug });
    else if (named || grouped.unassigned.length > 0 || grouped.threads.length === 0)
      setSelection({ kind: "unassigned" });
    else setSelection({ kind: "thread", slug: grouped.threads[0]!.slug });
  }, [selection, ready, sessions, grouped, initialSessionId]);

  const awaitingRetryCount = sessions.filter((session) => digestAwaitsRetry(session.digest)).length;
  const bulkRunning = bulkQueue.length > 0;

  const handleGenerateDigest = async (sessionId: string): Promise<void> => {
    setRefusal(null);
    setGenerating(true);
    try {
      const result = await window.api.session.generateDigest(sessionId);
      if (result.refused) setRefusal(handleFreeSessionsRefusal(result.refused));
    } finally {
      setGenerating(false);
      void refresh();
    }
  };

  // One queue for both bulk paths ("Retry all" and "Summarize missing"):
  // main runs them on the same sequential runner, one model call at a time.
  const trackQueue = async (
    request: () => Promise<Pick<RedigestFailedResult, "sessionIds" | "refused">>,
  ): Promise<void> => {
    finishedDuringRequest.current = new Set();
    setRefusal(null);
    const { sessionIds, refused } = await request();
    if (refused.length > 0) {
      const code = refused.some((entry) => entry.code === "sign-in-required")
        ? "sign-in-required"
        : refused[0]!.code;
      setRefusal(handleFreeSessionsRefusal(code));
    }
    setBulkQueue(sessionIds.filter((id) => !finishedDuringRequest.current.has(id)));
    setBulkTotal(sessionIds.length);
    void refresh();
  };

  const handleRedigestFailed = (): Promise<void> =>
    trackQueue(() => window.api.session.redigestFailed());

  const handleResummarize = (sessionIds: string[]): Promise<void> =>
    trackQueue(() => window.api.session.resummarize(sessionIds));

  const handleCreateThread = async (name: string): Promise<void> => {
    setCreateError(null);
    try {
      const meeting = await window.api.meetings.create(name);
      setCreating(false);
      setSelection({ kind: "thread", slug: meeting.slug });
      setOpenCallId(null);
    } catch (failure) {
      const message = failure instanceof Error ? failure.message : String(failure);
      setCreateError(t("history.actionFailed", { message }));
    }
  };

  // A selected thread that no longer exists (deleted here or elsewhere) falls
  // back to "Not in a thread", where its calls now are.
  const selectedThread =
    selection?.kind === "thread"
      ? grouped.threads.find((thread) => thread.slug === selection.slug)
      : undefined;
  const showingUnassigned = selection !== null && !selectedThread;

  const callProps = {
    onOpen: (sessionId: string) => setOpenCallId(sessionId),
    busy: (sessionId: string) => generating || bulkQueue.includes(sessionId),
    onGenerateDigest: (sessionId: string) => void handleGenerateDigest(sessionId),
    onResummarize: (sessionIds: string[]) => void handleResummarize(sessionIds),
    bulkProgress: bulkRunning
      ? { current: bulkTotal - bulkQueue.length + 1, total: bulkTotal }
      : null,
  };

  // The call page being shown, if its call still exists (a deleted one falls
  // back to the list).
  const openCall = openCallId ? sessions.find((s) => s.sessionId === openCallId) : undefined;

  if (!ready && sessions.length === 0) {
    return (
      <div className={styles.page}>
        <p className={styles.loadingHint}>
          <YuiFace state="looking" size={28} />
          {t("history.loading")}
        </p>
      </div>
    );
  }

  return (
    <div className={styles.page}>
      <nav className={styles.groups} aria-label={t("history.title")}>
        <div className={styles.groupsHeader}>
          <h1 className={styles.title}>{t("history.title")}</h1>
          <Button type="button" variant="secondary" onClick={() => setCreating(true)}>
            {t("history.newThread")}
          </Button>
          {(awaitingRetryCount > 0 || bulkRunning) && (
            <Button
              type="button"
              variant="secondary"
              className={styles.bulkButton}
              disabled={bulkRunning}
              onClick={() => void handleRedigestFailed()}
            >
              {bulkRunning
                ? t("history.redigestFailedRunning", {
                    remaining: bulkTotal - bulkQueue.length + 1,
                    total: bulkTotal,
                  })
                : t("history.redigestFailedButton", { count: awaitingRetryCount })}
            </Button>
          )}
        </div>

        <div className={styles.groupList}>
          {creating && (
            <div className={styles.newThread}>
              <NewThreadForm
                onCreate={(name) => void handleCreateThread(name)}
                onCancel={() => {
                  setCreating(false);
                  setCreateError(null);
                }}
              />
              {createError && (
                <p className={styles.digestError} role="alert">
                  {createError}
                </p>
              )}
            </div>
          )}
          <h2 className={styles.kicker}>{t("history.threadsKicker")}</h2>
          {grouped.threads.length === 0 ? (
            <p className={styles.hint}>{t("history.noThreads")}</p>
          ) : (
            <ul className={styles.rows}>
              {grouped.threads.map((thread) => (
                <li key={thread.slug}>
                  <button
                    type="button"
                    className={styles.row}
                    aria-pressed={selectedThread?.slug === thread.slug}
                    onClick={() => {
                      setSelection({ kind: "thread", slug: thread.slug });
                      setOpenCallId(null);
                    }}
                  >
                    <span className={styles.rowName}>{thread.name}</span>
                    <span className={styles.mono}>
                      {t("history.callCount", { count: thread.calls.length })}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
          <ul className={styles.rows}>
            <li>
              <button
                type="button"
                className={`${styles.row} ${styles.unassignedRow}`}
                aria-pressed={showingUnassigned}
                onClick={() => {
                  setSelection({ kind: "unassigned" });
                  setOpenCallId(null);
                }}
              >
                <span className={styles.rowName}>{t("history.unassignedName")}</span>
                <span className={styles.mono}>
                  {t("history.callCount", { count: grouped.unassigned.length })}
                </span>
                <span className={styles.rowHint}>{t("history.unassignedHint")}</span>
              </button>
            </li>
          </ul>
        </div>
      </nav>

      <section className={styles.detail} aria-label={t("history.calls")}>
        {refusal !== null && (
          <div className={styles.freeSessionsRefusal} role="alert">
            <FreeSessionsRefusalView code={refusal} />
          </div>
        )}
        {openCall && (
          <CallPage
            // A fresh editing state per call.
            key={openCall.sessionId}
            call={openCall}
            backLabel={selectedThread ? selectedThread.name : t("history.unassignedName")}
            thread={meetings.find((meeting) => meeting.slug === openCall.meetingSlug)}
            threads={meetings}
            profiles={profiles}
            callProps={callProps}
            onBack={() => setOpenCallId(null)}
          />
        )}
        {!openCall && selectedThread && (
          <ThreadDetail
            // A fresh editing state per thread.
            key={selectedThread.slug}
            thread={selectedThread}
            profiles={profiles}
            callProps={callProps}
            onDeleted={() => setSelection({ kind: "unassigned" })}
          />
        )}
        {!openCall && showingUnassigned && (
          <UnassignedView
            calls={grouped.unassigned}
            hasAnySession={sessions.length > 0}
            threads={meetings}
            profiles={profiles}
            keepVisibleId={initialSessionId}
            callProps={callProps}
          />
        )}
      </section>
    </div>
  );
}

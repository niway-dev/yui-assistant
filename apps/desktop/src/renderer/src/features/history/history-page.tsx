import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useLocale, useTranslations } from "@invisible-assistant/i18n";
import { ArrowLeft, ChevronRight, FolderInput, Plus, Search } from "lucide-react";
import {
  digestAwaitsRetry,
  openCommitmentCount,
  QUICK_CALL_SLUG,
  type MeetingThread,
  type SessionDigestState,
  type SessionSummary,
} from "@shared/types";
import { formatSessionDate, sessionMinutes } from "@renderer/features/home/session-meta";
import { useProfiles } from "@renderer/features/profiles/use-profiles";
import { ThreadView } from "@renderer/features/thread/thread-view";
import { AssignDialog } from "@renderer/features/threads/assign-dialog";
import {
  orderThreadsByActivity,
  splitCallsByThread,
} from "@renderer/features/threads/thread-calls";
import { ThreadDetail } from "@renderer/features/threads/thread-detail";
import { useMeetingThreads } from "@renderer/features/threads/use-meeting-threads";
import { Button } from "@renderer/ui/button";
import { TextField } from "@renderer/ui/text-field";
import { YuiFace } from "@renderer/ui/yui-face";
import styles from "./history.module.css";
import { useSessionEvents, useSessionHistory } from "./use-session-history";

type DigestStatusMessageKey =
  | "history.digestNotStarted"
  | "history.digestPending"
  | "history.digestPendingError"
  | "history.digestComplete"
  | "history.digestRefused"
  | "history.digestFailed";

/**
 * `pending` alone means the digest is genuinely queued right now — fired by
 * `closeSession`'s detached digest, `resumePendingDigests` at launch, or an
 * in-flight manual retry. `pending` *with* a recorded `lastError` means a
 * previous attempt already failed and left the mark `pending` for another
 * try (D24's own attempt-cap retry — `digest.ts`'s `recordAttemptFailure`
 * only goes terminal `failed` once the cap is reached) — nothing is running
 * until that retry actually fires. Badging both cases the same
 * "Summarizing…" text claims work is in progress that may not be; this is
 * the one place that tells them apart.
 */
function digestStatusKey(digest: SessionDigestState): DigestStatusMessageKey {
  switch (digest.status) {
    case "not-started":
      return "history.digestNotStarted";
    case "pending":
      return digest.lastError ? "history.digestPendingError" : "history.digestPending";
    case "complete":
      return "history.digestComplete";
    case "refused":
      return "history.digestRefused";
    case "failed":
      return "history.digestFailed";
  }
}

/**
 * Which manual digest action a call offers, if any — mirrors
 * `SessionManager.generateDigest`'s own branches. A terminal
 * `failed`/`refused` digest gets D24's "Generate summary" (a fresh attempt
 * cycle); a `pending` digest *with* a recorded error gets "Retry summary",
 * which spends one of the attempts D24 already allows it rather than
 * resetting the count. A `pending` digest with no error is genuinely in
 * flight and offers nothing.
 */
function digestActionKey(
  digest: SessionDigestState,
): "history.generateDigestButton" | "history.retryDigestButton" | null {
  if (digest.status === "failed" || digest.status === "refused") {
    return "history.generateDigestButton";
  }
  if (digest.status === "pending" && digest.lastError) return "history.retryDigestButton";
  return null;
}

/** What the right pane lists: one thread, or every call in no thread. */
type Selection = { kind: "thread"; id: string } | { kind: "ungrouped" };

export interface HistoryPageProps {
  /** A call to open on arrival, with its thread. Read once, at mount. */
  initialSessionId?: string | null;
  /** "Continue thread": Home, with this thread and its default help preselected. */
  onContinueThread?: (threadId: string) => void;
}

/**
 * History by thread — Claude Design "App 1 Home v2"'s History screen
 * (ADR-0048, ADR-0050).
 *
 * Left: a search over calls and threads, every thread with its open
 * commitments, and "Not in a thread" — an ordinary entry, not an inbox to
 * clear. Right: a thread's detail (memory, preparation, calls), the calls in
 * no thread, or one call's full record — its summary state and its
 * conversation, rendered by the same `<ThreadView>` and projection the live
 * view uses — with "Add to thread…".
 *
 * Membership is only what each session records (`threadId`): nothing is
 * grouped by profile or matched automatically.
 */
export function HistoryPage({ initialSessionId = null, onContinueThread }: HistoryPageProps = {}) {
  const t = useTranslations();
  const locale = useLocale();
  const { sessions, loading, refresh } = useSessionHistory();
  const { profiles } = useProfiles();
  const { threads, loading: threadsLoading } = useMeetingThreads();
  const { byThread, ungrouped } = useMemo(
    () => splitCallsByThread(sessions, threads),
    [sessions, threads],
  );
  const orderedThreads = useMemo(
    () => orderThreadsByActivity(threads, byThread),
    [threads, byThread],
  );

  const [selection, setSelection] = useState<Selection | null>(null);
  const [openCallId, setOpenCallId] = useState<string | null>(initialSessionId);
  const [assigning, setAssigning] = useState<SessionSummary | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [newName, setNewName] = useState("");
  const [query, setQuery] = useState("");
  const [generating, setGenerating] = useState(false);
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

  // A thread change can move a call (assignment from this or another
  // window): re-read the sessions, whose `threadId` is the membership.
  useEffect(() => window.api.meetingThreads.onChanged(() => void refresh()), [refresh]);

  /** Where a call is listed. */
  const placeOf = useCallback(
    (call: SessionSummary): Selection =>
      call.threadId && byThread.has(call.threadId)
        ? { kind: "thread", id: call.threadId }
        : { kind: "ungrouped" },
    [byThread],
  );

  // First selection, once the sessions are in: the place of the named call
  // (opened), else the most recently active thread, else Not in a thread.
  useEffect(() => {
    if (selection !== null || loading || threadsLoading) return;
    const named = initialSessionId
      ? sessions.find((session) => session.sessionId === initialSessionId)
      : undefined;
    if (named) {
      setSelection(placeOf(named));
      return;
    }
    const first = orderedThreads[0];
    setSelection(first ? { kind: "thread", id: first.id } : { kind: "ungrouped" });
  }, [selection, loading, threadsLoading, sessions, orderedThreads, initialSessionId, placeOf]);

  const awaitingRetryCount = sessions.filter((session) => digestAwaitsRetry(session.digest)).length;
  const bulkRunning = bulkQueue.length > 0;

  const handleGenerateDigest = async (sessionId: string): Promise<void> => {
    setGenerating(true);
    try {
      await window.api.session.generateDigest(sessionId);
    } finally {
      setGenerating(false);
      void refresh();
    }
  };

  const handleRedigestFailed = async (): Promise<void> => {
    finishedDuringRequest.current = new Set();
    const { sessionIds } = await window.api.session.redigestFailed();
    setBulkQueue(sessionIds.filter((id) => !finishedDuringRequest.current.has(id)));
    setBulkTotal(sessionIds.length);
    void refresh();
  };

  const createThread = async (): Promise<void> => {
    if (newName.trim() === "") return;
    const created = await window.api.meetingThreads.create({
      name: newName,
      defaultProfileSlug: null,
    });
    if (!created.ok) {
      setNotice(created.error.message);
      return;
    }
    setCreating(false);
    setNewName("");
    setNotice(null);
    setSelection({ kind: "thread", id: created.value.id });
    setOpenCallId(null);
  };

  const profileName = (slug: string): string =>
    slug === QUICK_CALL_SLUG
      ? t("history.quickCall")
      : (profiles.find((profile) => profile.slug === slug)?.name ?? slug);
  const threadName = (threadId: string | null | undefined): string =>
    (threadId ? threads.find((thread) => thread.id === threadId)?.name : undefined) ??
    t("threads.notInThread");
  const callTitle = useCallback(
    (call: SessionSummary): string =>
      call.profileSlug === QUICK_CALL_SLUG
        ? t("history.quickCallOn", { date: formatSessionDate(locale, call.startedAt) })
        : t("history.callLabel", {
            date: formatSessionDate(locale, call.startedAt),
            time: new Intl.DateTimeFormat(locale, { hour: "2-digit", minute: "2-digit" }).format(
              new Date(call.startedAt),
            ),
          }),
    [locale, t],
  );
  const callLength = (call: SessionSummary): string =>
    call.endedAt === null
      ? t("history.callOngoing")
      : t("history.callMinutes", { minutes: sessionMinutes(call.startedAt, call.endedAt) });

  // A search over what a call and a thread are known by today: thread
  // names, and a call's title, profile and thread. Transcripts and answers
  // are not searched — they are loaded per call.
  const needle = query.trim().toLowerCase();
  const threadResults =
    needle === ""
      ? []
      : orderedThreads.filter((thread) => thread.name.toLowerCase().includes(needle));
  const callResults =
    needle === ""
      ? []
      : [...sessions]
          .sort((a, b) => b.startedAt - a.startedAt)
          .filter((call) =>
            `${callTitle(call)} ${profileName(call.profileSlug)} ${call.threadId ? threadName(call.threadId) : ""}`
              .toLowerCase()
              .includes(needle),
          );

  const selectedThread =
    selection?.kind === "thread" ? threads.find((thread) => thread.id === selection.id) : undefined;
  const ungroupedSelected = selection?.kind === "ungrouped";
  const openCall = openCallId
    ? sessions.find((session) => session.sessionId === openCallId)
    : undefined;

  const openFromList = (call: SessionSummary): void => {
    setSelection(placeOf(call));
    setOpenCallId(call.sessionId);
    setNotice(null);
  };

  const selectThread = (threadId: string): void => {
    setSelection({ kind: "thread", id: threadId });
    setOpenCallId(null);
    setNotice(null);
  };

  if (loading && sessions.length === 0 && threads.length === 0) {
    return (
      <div className={styles.page}>
        <p className={styles.loadingHint}>
          <YuiFace state="looking" size={28} />
          {t("history.loading")}
        </p>
      </div>
    );
  }

  const callRow = (call: SessionSummary) => (
    <li key={call.sessionId}>
      <button type="button" className={styles.callRow} onClick={() => openFromList(call)}>
        <span className={styles.callText}>
          <span className={styles.callTitle}>{callTitle(call)}</span>
          <span className={styles.callMeta}>
            {`${profileName(call.profileSlug)} · ${callLength(call)}`}
          </span>
        </span>
        <span className={styles.badge} data-status={call.digest.status}>
          {t(digestStatusKey(call.digest))}
        </span>
        <ChevronRight className={styles.chevron} aria-hidden="true" />
      </button>
    </li>
  );

  const callCounts = new Map([...byThread].map(([id, calls]) => [id, calls.length]));

  return (
    <div className={styles.page}>
      <nav className={styles.groups} aria-label={t("history.title")}>
        <div className={styles.groupsHeader}>
          <h1 className={styles.title}>{t("history.title")}</h1>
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
          {(sessions.length > 0 || threads.length > 0) && (
            <label className={styles.search}>
              <Search className={styles.searchIcon} aria-hidden="true" />
              <input
                type="search"
                value={query}
                placeholder={t("threads.searchPlaceholder")}
                aria-label={t("threads.searchPlaceholder")}
                onChange={(event) => setQuery(event.target.value)}
              />
            </label>
          )}
        </div>

        {needle !== "" ? (
          <div className={styles.groupList}>
            <h2 className={styles.kicker}>
              {t("history.results", { count: threadResults.length + callResults.length })}
            </h2>
            {threadResults.length + callResults.length === 0 ? (
              <p className={styles.hint}>{t("threads.noResults")}</p>
            ) : (
              <ul className={styles.rows}>
                {threadResults.map((thread) => (
                  <li key={thread.id}>
                    <button
                      type="button"
                      className={styles.row}
                      onClick={() => {
                        selectThread(thread.id);
                        setQuery("");
                      }}
                    >
                      <span className={styles.rowName}>{thread.name}</span>
                      <span className={styles.rowMeta}>{t("threads.threadResult")}</span>
                    </button>
                  </li>
                ))}
                {callResults.map((call) => (
                  <li key={call.sessionId}>
                    <button
                      type="button"
                      className={styles.row}
                      onClick={() => {
                        openFromList(call);
                        setQuery("");
                      }}
                    >
                      <span className={styles.rowName}>{callTitle(call)}</span>
                      <span className={styles.rowMeta}>
                        {`${profileName(call.profileSlug)} · ${threadName(call.threadId)}`}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        ) : (
          <div className={styles.groupList}>
            <div className={styles.kickerRow}>
              <h2 className={styles.kicker}>{t("threads.threads")}</h2>
              <button
                type="button"
                className={styles.kickerAction}
                aria-label={t("threads.newThread")}
                onClick={() => setCreating(true)}
              >
                <Plus aria-hidden="true" />
              </button>
            </div>
            {creating && (
              <div className={styles.newThread}>
                <TextField
                  aria-label={t("threads.newThreadName")}
                  placeholder={t("threads.newThreadName")}
                  value={newName}
                  autoFocus
                  onChange={(event) => setNewName(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") void createThread();
                    if (event.key === "Escape") {
                      setCreating(false);
                      setNewName("");
                    }
                  }}
                />
                <Button
                  type="button"
                  variant="secondary"
                  disabled={newName.trim() === ""}
                  onClick={() => void createThread()}
                >
                  {t("threads.create")}
                </Button>
              </div>
            )}
            {orderedThreads.length === 0 && !creating && (
              <p className={styles.hint}>{t("threads.noThreadsYet")}</p>
            )}
            <ul className={styles.rows}>
              {orderedThreads.map((thread) => (
                <li key={thread.id}>
                  <ThreadRow
                    thread={thread}
                    callCount={callCounts.get(thread.id) ?? 0}
                    selected={selectedThread?.id === thread.id}
                    onSelect={() => selectThread(thread.id)}
                  />
                </li>
              ))}
            </ul>
            <button
              type="button"
              className={`${styles.row} ${styles.quickRow}`}
              aria-pressed={ungroupedSelected}
              onClick={() => {
                setSelection({ kind: "ungrouped" });
                setOpenCallId(null);
                setNotice(null);
              }}
            >
              <span className={styles.rowHead}>
                <span className={styles.rowName}>{t("threads.notInThread")}</span>
                <span className={styles.count}>{ungrouped.length}</span>
              </span>
              <span className={styles.rowMeta}>{t("threads.notInThreadNote")}</span>
            </button>
          </div>
        )}
      </nav>

      <section className={styles.detail} aria-label={t("history.calls")}>
        {notice && (
          <p className={styles.notice} role="status">
            {notice}
          </p>
        )}
        {openCall ? (
          <CallDetail
            call={openCall}
            title={callTitle(openCall)}
            meta={`${formatSessionDate(locale, openCall.startedAt)} · ${callLength(openCall)} · ${profileName(openCall.profileSlug)} · ${threadName(openCall.threadId)}`}
            backLabel={
              placeOf(openCall).kind === "thread"
                ? threadName(openCall.threadId)
                : t("threads.notInThread")
            }
            onBack={() => {
              setSelection(placeOf(openCall));
              setOpenCallId(null);
              setNotice(null);
            }}
            busy={generating || bulkQueue.includes(openCall.sessionId)}
            onGenerateDigest={() => void handleGenerateDigest(openCall.sessionId)}
            onAssign={() => setAssigning(openCall)}
          />
        ) : selectedThread ? (
          <ThreadDetail
            key={selectedThread.id}
            thread={selectedThread}
            calls={byThread.get(selectedThread.id) ?? []}
            profiles={profiles}
            quickHelpName={t("history.quickCall")}
            callTitle={callTitle}
            renderCall={callRow}
            onOpenCall={(sessionId) => {
              setOpenCallId(sessionId);
              setNotice(null);
            }}
            onContinue={() => onContinueThread?.(selectedThread.id)}
          />
        ) : ungroupedSelected ? (
          <>
            <header className={styles.detailHeader}>
              <h2 className={styles.detailTitle}>{t("threads.notInThread")}</h2>
              <p className={styles.detailDescription}>{t("threads.notInThreadDescription")}</p>
            </header>
            {ungrouped.length === 0 ? (
              <p className={styles.hint}>
                {sessions.length === 0 ? t("history.empty") : t("threads.everyCallInThread")}
              </p>
            ) : (
              <ul className={styles.callList}>{ungrouped.map((call) => callRow(call))}</ul>
            )}
          </>
        ) : null}
      </section>

      {assigning && (
        <AssignDialog
          call={assigning}
          threads={orderedThreads}
          callCounts={callCounts}
          onClose={() => setAssigning(null)}
          onAssigned={(threadId) => {
            setAssigning(null);
            setSelection(threadId ? { kind: "thread", id: threadId } : { kind: "ungrouped" });
            setNotice(threadId ? t("threads.callAdded") : t("threads.callRemoved"));
            void refresh();
          }}
        />
      )}
    </div>
  );
}

function ThreadRow({
  thread,
  callCount,
  selected,
  onSelect,
}: {
  thread: MeetingThread;
  callCount: number;
  selected: boolean;
  onSelect: () => void;
}) {
  const t = useTranslations();
  const open = openCommitmentCount(thread);
  return (
    <button type="button" className={styles.row} aria-pressed={selected} onClick={onSelect}>
      <span className={styles.rowHead}>
        <span className={styles.rowName}>{thread.name}</span>
        {open > 0 && (
          <span className={styles.attention}>{t("threads.openCount", { count: open })}</span>
        )}
      </span>
      <span className={styles.rowMeta}>{t("threads.callCount", { count: callCount })}</span>
    </button>
  );
}

/** One call's record: its summary state, then the conversation, loaded on open. */
function CallDetail({
  call,
  title,
  meta,
  backLabel,
  onBack,
  busy,
  onGenerateDigest,
  onAssign,
}: {
  call: SessionSummary;
  title: string;
  meta: string;
  backLabel: string;
  onBack: () => void;
  busy: boolean;
  onGenerateDigest: () => void;
  onAssign: () => void;
}) {
  const t = useTranslations();
  const { events, loading } = useSessionEvents(call.sessionId);
  const actionKey = digestActionKey(call.digest);
  const failed = digestAwaitsRetry(call.digest);
  return (
    <>
      <button type="button" className={styles.back} onClick={onBack}>
        <ArrowLeft className={styles.backIcon} aria-hidden="true" />
        {backLabel}
      </button>
      <header className={`${styles.detailHeader} ${styles.callHeader}`}>
        <div>
          <h2 className={styles.detailTitle}>{title}</h2>
          <p className={styles.detailMeta}>{meta}</p>
        </div>
        {call.endedAt !== null && (
          <Button type="button" variant="secondary" onClick={onAssign}>
            <FolderInput className={styles.buttonIcon} aria-hidden="true" />
            {call.threadId ? t("threads.moveCall") : t("threads.addToThread")}
          </Button>
        )}
      </header>

      {call.preparation && (
        <div className={styles.preparationCard}>
          <h3 className={styles.cardKicker}>{t("threads.preparationMoved")}</h3>
          <p className={styles.preparationText}>{call.preparation}</p>
        </div>
      )}

      <div className={styles.summaryCard} data-failed={failed || undefined}>
        <div className={styles.summaryHead}>
          <h3 className={styles.cardKicker}>{t("history.summary")}</h3>
          <span className={styles.badge} data-status={call.digest.status}>
            {t(digestStatusKey(call.digest))}
          </span>
          {actionKey && (
            <Button
              type="button"
              variant="secondary"
              className={styles.summaryAction}
              disabled={busy}
              onClick={onGenerateDigest}
            >
              {t(actionKey)}
            </Button>
          )}
        </div>
        {/* The recorded `lastError` is shown whenever one is on file — failed,
            refused and pending-with-error alike; a `pending` digest with no
            error is genuinely queued and has nothing to report. */}
        {call.digest.lastError && (
          <p className={styles.digestError}>
            {t("history.digestLastError", { message: call.digest.lastError })}
          </p>
        )}
      </div>

      <div className={styles.conversation}>
        <h3 className={styles.cardKicker}>{t("history.conversation")}</h3>
        {loading ? (
          <p className={styles.loadingHint}>
            <YuiFace state="looking" size={28} />
            {t("history.loading")}
          </p>
        ) : (
          <ThreadView events={events} />
        )}
      </div>
    </>
  );
}

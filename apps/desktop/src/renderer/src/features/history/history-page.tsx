import { useEffect, useMemo, useRef, useState } from "react";
import { useLocale, useTranslations } from "@invisible-assistant/i18n";
import { ChevronDown, ChevronUp } from "lucide-react";
import { digestAwaitsRetry, type SessionDigestState, type SessionSummary } from "@shared/types";
import { formatSessionDate, sessionMinutes } from "@renderer/features/home/session-meta";
import { useProfiles } from "@renderer/features/profiles/use-profiles";
import { ThreadView } from "@renderer/features/thread/thread-view";
import { Button } from "@renderer/ui/button";
import { YuiFace } from "@renderer/ui/yui-face";
import { groupSessionsByThread, type HistoryThread } from "./group-sessions";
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

/** What the right pane shows: a thread, or one quick call that belongs to none. */
type Selection = { kind: "thread"; slug: string } | { kind: "loose"; sessionId: string };

export interface HistoryPageProps {
  /** A call to open on arrival, with its thread. Read once, at mount. */
  initialSessionId?: string | null;
  /** "Continue thread": back to Home with this thread's profile selected. */
  onContinueThread?: (profileSlug: string) => void;
}

/**
 * History, grouped by thread (Claude Design "App 1 Home", History screen).
 *
 * Left: every thread — today, a profile's own run of calls
 * (`group-sessions.ts`) — and the quick calls that belong to none. Right: the
 * selected thread's calls as a timeline, newest first; a call opens in place
 * to its full record, rendered by the same `<ThreadView>` and projection the
 * live view uses — not a second rendering path.
 *
 * Not drawn yet, because nothing produces them: the thread's "Still open" and
 * "Decided" cards, each call's one-line summary and its ask/capture counts,
 * and moving a quick call into a thread. See
 * `docs/backlog/2026-10-16-threads-history-and-carryover.md`.
 */
export function HistoryPage({ initialSessionId = null, onContinueThread }: HistoryPageProps = {}) {
  const t = useTranslations();
  const locale = useLocale();
  const { sessions, loading, refresh } = useSessionHistory();
  const { profiles } = useProfiles();
  const grouped = useMemo(() => groupSessionsByThread(sessions, profiles), [sessions, profiles]);

  const [selection, setSelection] = useState<Selection | null>(null);
  const [openCallId, setOpenCallId] = useState<string | null>(initialSessionId);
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

  // First selection, once the sessions are in: the thread holding the call
  // Home named, else the most recently active thread (its newest call open),
  // else the newest quick call.
  useEffect(() => {
    if (selection !== null || sessions.length === 0) return;
    const named = initialSessionId
      ? sessions.find((session) => session.sessionId === initialSessionId)
      : undefined;
    const target = named ?? grouped.threads[0]?.calls[0] ?? grouped.loose[0];
    if (!target) return;
    const thread = grouped.threads.find((candidate) =>
      candidate.calls.some((call) => call.sessionId === target.sessionId),
    );
    setSelection(
      thread
        ? { kind: "thread", slug: thread.slug }
        : { kind: "loose", sessionId: target.sessionId },
    );
    setOpenCallId(target.sessionId);
  }, [selection, sessions, grouped, initialSessionId]);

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

  const selectedThread =
    selection?.kind === "thread"
      ? grouped.threads.find((thread) => thread.slug === selection.slug)
      : undefined;
  const selectedLoose =
    selection?.kind === "loose"
      ? grouped.loose.find((session) => session.sessionId === selection.sessionId)
      : undefined;

  const callProps = {
    openCallId,
    onToggle: (sessionId: string) =>
      setOpenCallId((current) => (current === sessionId ? null : sessionId)),
    busy: (sessionId: string) => generating || bulkQueue.includes(sessionId),
    onGenerateDigest: (sessionId: string) => void handleGenerateDigest(sessionId),
  };

  if (loading && sessions.length === 0) {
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
      <nav className={styles.threads} aria-label={t("history.threads")}>
        <div className={styles.threadsHeader}>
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
        </div>

        {sessions.length === 0 ? (
          <p className={styles.hint}>{t("history.empty")}</p>
        ) : (
          <div className={styles.threadList}>
            {grouped.threads.length > 0 && (
              <>
                <h2 className={styles.kicker}>{t("history.threads")}</h2>
                <ul className={styles.rows}>
                  {grouped.threads.map((thread) => (
                    <li key={thread.slug}>
                      <ThreadRow
                        thread={thread}
                        locale={locale}
                        selected={selectedThread?.slug === thread.slug}
                        onSelect={() => {
                          setSelection({ kind: "thread", slug: thread.slug });
                          setOpenCallId(thread.calls[0]?.sessionId ?? null);
                        }}
                      />
                    </li>
                  ))}
                </ul>
              </>
            )}
            {grouped.loose.length > 0 && (
              <>
                <h2 className={styles.kicker}>{t("history.notInThread")}</h2>
                <ul className={styles.rows}>
                  {grouped.loose.map((session) => (
                    <li key={session.sessionId}>
                      <button
                        type="button"
                        className={`${styles.row} ${styles.looseRow}`}
                        aria-pressed={selectedLoose?.sessionId === session.sessionId}
                        onClick={() => {
                          setSelection({ kind: "loose", sessionId: session.sessionId });
                          setOpenCallId(session.sessionId);
                        }}
                      >
                        <span className={styles.rowName}>
                          {t("history.quickCallOn", {
                            date: formatSessionDate(locale, session.startedAt),
                          })}
                        </span>
                        <span className={styles.badge}>{t(digestStatusKey(session.digest))}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </div>
        )}
      </nav>

      <section className={styles.detail} aria-label={t("history.calls")}>
        {selectedThread && (
          <>
            <header className={styles.detailHeader}>
              <div className={styles.detailTitleBlock}>
                <h2 className={styles.detailTitle}>{selectedThread.name}</h2>
                <p className={styles.mono}>
                  {t("history.threadMeta", {
                    count: selectedThread.calls.length,
                    date: formatSessionDate(locale, selectedThread.since),
                  })}
                </p>
              </div>
              {selectedThread.exists && onContinueThread ? (
                <Button
                  type="button"
                  variant="primary"
                  onClick={() => onContinueThread(selectedThread.slug)}
                >
                  {t("history.continueThread")}
                </Button>
              ) : (
                !selectedThread.exists && (
                  <span className={styles.hint}>{t("history.profileGone")}</span>
                )
              )}
            </header>
            <h3 className={styles.kicker}>{t("history.calls")}</h3>
            <ol className={styles.timeline}>
              {selectedThread.calls.map((call, index) => (
                <CallCard
                  key={call.sessionId}
                  call={call}
                  label={t("history.callLabel", { n: selectedThread.calls.length - index })}
                  latest={index === 0}
                  locale={locale}
                  {...callProps}
                />
              ))}
            </ol>
          </>
        )}
        {selectedLoose && (
          <>
            <header className={styles.detailHeader}>
              <div className={styles.detailTitleBlock}>
                <h2 className={styles.detailTitle}>{t("history.quickCall")}</h2>
                <p className={styles.hint}>{t("history.quickCallNote")}</p>
              </div>
            </header>
            <ol className={styles.timeline}>
              <CallCard
                call={selectedLoose}
                label={t("history.quickCall")}
                latest
                locale={locale}
                {...callProps}
              />
            </ol>
          </>
        )}
      </section>
    </div>
  );
}

function ThreadRow({
  thread,
  locale,
  selected,
  onSelect,
}: {
  thread: HistoryThread;
  locale: string;
  selected: boolean;
  onSelect: () => void;
}) {
  const t = useTranslations();
  const toRetry = thread.calls.filter((call) => digestAwaitsRetry(call.digest)).length;
  return (
    <button type="button" className={styles.row} aria-pressed={selected} onClick={onSelect}>
      <span className={styles.rowHead}>
        <span className={styles.rowName}>{thread.name}</span>
        {toRetry > 0 && (
          <span className={styles.attention}>{t("history.toRetry", { count: toRetry })}</span>
        )}
      </span>
      <span className={styles.mono}>
        {t("history.threadMeta", {
          count: thread.calls.length,
          date: formatSessionDate(locale, thread.since),
        })}
      </span>
    </button>
  );
}

function CallCard({
  call,
  label,
  latest,
  locale,
  openCallId,
  onToggle,
  busy,
  onGenerateDigest,
}: {
  call: SessionSummary;
  label: string;
  latest: boolean;
  locale: string;
  openCallId: string | null;
  onToggle: (sessionId: string) => void;
  busy: (sessionId: string) => boolean;
  onGenerateDigest: (sessionId: string) => void;
}) {
  const t = useTranslations();
  const open = openCallId === call.sessionId;
  const actionKey = digestActionKey(call.digest);
  const meta =
    call.endedAt === null
      ? `${formatSessionDate(locale, call.startedAt)} · ${t("history.callOngoing")}`
      : t("history.callMeta", {
          date: formatSessionDate(locale, call.startedAt),
          minutes: sessionMinutes(call.startedAt, call.endedAt),
        });
  return (
    <li className={styles.timelineItem} data-latest={latest || undefined}>
      <div className={styles.callCard} data-open={open || undefined}>
        <button
          type="button"
          className={styles.callHead}
          aria-expanded={open}
          onClick={() => onToggle(call.sessionId)}
        >
          <span className={styles.callLabel}>{label}</span>
          <span className={styles.mono}>{meta}</span>
          <span className={styles.spacer} />
          <span className={styles.badge}>{t(digestStatusKey(call.digest))}</span>
          {open ? (
            <ChevronUp className={styles.chevron} aria-hidden="true" />
          ) : (
            <ChevronDown className={styles.chevron} aria-hidden="true" />
          )}
        </button>
        {open && (
          <CallRecord
            call={call}
            actionKey={actionKey}
            busy={busy(call.sessionId)}
            onGenerateDigest={() => onGenerateDigest(call.sessionId)}
          />
        )}
      </div>
    </li>
  );
}

/** An open call: its digest's state and the full record, loaded on open. */
function CallRecord({
  call,
  actionKey,
  busy,
  onGenerateDigest,
}: {
  call: SessionSummary;
  actionKey: ReturnType<typeof digestActionKey>;
  busy: boolean;
  onGenerateDigest: () => void;
}) {
  const t = useTranslations();
  const { events, loading } = useSessionEvents(call.sessionId);
  return (
    <div className={styles.callBody}>
      {/* The recorded `lastError` is shown whenever one is on file — failed,
          refused and pending-with-error alike; a `pending` digest with no
          error is genuinely queued and has nothing to report. */}
      {call.digest.lastError && (
        <p className={styles.digestError}>
          {t("history.digestLastError", { message: call.digest.lastError })}
        </p>
      )}
      {actionKey && (
        <div className={styles.detailActions}>
          <Button type="button" variant="secondary" disabled={busy} onClick={onGenerateDigest}>
            {t(actionKey)}
          </Button>
        </div>
      )}
      {loading ? (
        <p className={styles.loadingHint}>
          <YuiFace state="looking" size={28} />
          {t("history.loading")}
        </p>
      ) : (
        <ThreadView events={events} />
      )}
    </div>
  );
}

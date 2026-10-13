import { useEffect, useRef, useState } from "react";
import { useTranslations } from "@invisible-assistant/i18n";
import { digestAwaitsRetry, type SessionDigestState, type SessionSummary } from "@shared/types";
import { ThreadView } from "@renderer/features/thread/thread-view";
import { Button } from "@renderer/ui/button";
import { Card } from "@renderer/ui/card";
import { YuiFace } from "@renderer/ui/yui-face";
import styles from "./history.module.css";
import { useSessionEvents, useSessionHistory } from "./use-session-history";

function formatTimestamp(t: number): string {
  return new Date(t).toLocaleString();
}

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
 * until that retry actually fires, which for two stored real sessions never
 * happened, at least not before the app was closed. Badging both cases the
 * same "Summarizing…" text claims work is in progress that may not be;
 * this is the one place that tells them apart.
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
 * Which manual digest action a session's detail view offers, if any —
 * mirrors `SessionManager.generateDigest`'s own branches. A terminal
 * `failed`/`refused` digest gets D24's "Generate summary" (a fresh attempt
 * cycle); a `pending` digest *with* a recorded error gets "Retry summary",
 * which spends one of the attempts D24 already allows it rather than
 * resetting the count. A `pending` digest with no error is genuinely in
 * flight and offers nothing — there is nothing to retry yet.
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

/**
 * The History view (`docs/execution-plan.md` Phase 9): every stored
 * session, and a detail view that renders one using the exact same
 * `<ThreadView>` component and projection Phase 7 already built for the
 * live view — not a second rendering path.
 */
export interface HistoryPageProps {
  /** A session to open on arrival — Home's "pick up where you left off" cards name one. Read once, at mount. */
  initialSessionId?: string | null;
}

export function HistoryPage({ initialSessionId = null }: HistoryPageProps = {}) {
  const t = useTranslations();
  const { sessions, loading, refresh } = useSessionHistory();
  const [selectedSessionId, setSelectedSessionId] = useState<string | null>(initialSessionId);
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
  const { events, loading: eventsLoading } = useSessionEvents(selectedSessionId);

  useEffect(
    () =>
      window.api.session.onDigestFinished(({ sessionId }) => {
        finishedDuringRequest.current.add(sessionId);
        setBulkQueue((queue) => queue.filter((id) => id !== sessionId));
      }),
    [],
  );

  const selected: SessionSummary | undefined = sessions.find(
    (session) => session.sessionId === selectedSessionId,
  );
  const awaitingRetryCount = sessions.filter((session) => digestAwaitsRetry(session.digest)).length;
  const bulkRunning = bulkQueue.length > 0;
  const selectedActionKey = selected ? digestActionKey(selected.digest) : null;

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

  return (
    <div className={styles.page}>
      <Card title={t("history.title")} description={t("history.description")}>
        {loading && sessions.length === 0 ? (
          <p className={styles.loadingHint}>
            <YuiFace state="looking" size={28} />
            {t("history.loading")}
          </p>
        ) : sessions.length === 0 ? (
          <p className={styles.hint}>{t("history.empty")}</p>
        ) : (
          <>
            {(awaitingRetryCount > 0 || bulkRunning) && (
              <div className={styles.listActions}>
                <Button
                  type="button"
                  variant="secondary"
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
              </div>
            )}
            <ul className={styles.list}>
              {sessions.map((session) => (
                <li key={session.sessionId}>
                  <button
                    type="button"
                    className={[
                      styles.listItem,
                      session.sessionId === selectedSessionId && styles.listItemActive,
                    ]
                      .filter(Boolean)
                      .join(" ")}
                    onClick={() => setSelectedSessionId(session.sessionId)}
                  >
                    <span>
                      <strong>{session.profileSlug}</strong> — {formatTimestamp(session.startedAt)}
                    </span>
                    <span className={styles.digestBadge}>{t(digestStatusKey(session.digest))}</span>
                  </button>
                </li>
              ))}
            </ul>
          </>
        )}
      </Card>

      {selected && (
        <Card
          title={t("history.detailTitle", { profileSlug: selected.profileSlug })}
          description={formatTimestamp(selected.startedAt)}
        >
          {/*
            The recorded `lastError` is shown whenever one is on file —
            failed, refused, and now pending-with-error alike (a `pending`
            digest with no error is genuinely queued and has nothing to
            report). Same field, same treatment, regardless of which status
            it is currently attached to.
          */}
          {selected.digest.lastError && (
            <p className={styles.digestError}>
              {t("history.digestLastError", { message: selected.digest.lastError })}
            </p>
          )}
          <div className={styles.detailActions}>
            {selectedActionKey && (
              <Button
                type="button"
                variant="secondary"
                disabled={generating || bulkQueue.includes(selected.sessionId)}
                onClick={() => void handleGenerateDigest(selected.sessionId)}
              >
                {t(selectedActionKey)}
              </Button>
            )}
          </div>
          {eventsLoading ? (
            <p className={styles.loadingHint}>
              <YuiFace state="looking" size={28} />
              {t("history.loading")}
            </p>
          ) : (
            <ThreadView events={events} />
          )}
        </Card>
      )}
    </div>
  );
}

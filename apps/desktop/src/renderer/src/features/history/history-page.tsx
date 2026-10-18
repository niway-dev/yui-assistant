import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useLocale, useTranslations } from "@invisible-assistant/i18n";
import { Check, ChevronDown, ChevronUp, Copy } from "lucide-react";
import { digestAwaitsRetry, type SessionDigestState, type SessionSummary } from "@shared/types";
import { formatSessionDate, sessionMinutes } from "@renderer/features/home/session-meta";
import { useProfiles } from "@renderer/features/profiles/use-profiles";
import { AnswerMarkdown } from "@renderer/features/thread/answer-markdown";
import { threadToText } from "@renderer/features/thread/thread-transcript";
import { ThreadView } from "@renderer/features/thread/thread-view";
import { Button } from "@renderer/ui/button";
import { YuiFace } from "@renderer/ui/yui-face";
import { groupSessionsByProfile, type ProfileCalls } from "./group-sessions";
import styles from "./history.module.css";
import { useSessionDigest, useSessionEvents, useSessionHistory } from "./use-session-history";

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

/** What the right pane shows: one profile's calls, or one quick call. */
type Selection = { kind: "profile"; slug: string } | { kind: "quick"; sessionId: string };

export interface HistoryPageProps {
  /** A call to open on arrival, with its group. Read once, at mount. */
  initialSessionId?: string | null;
}

/**
 * History, grouped by profile — the layout of Claude Design "App 1 Home"'s
 * History screen, with honest names.
 *
 * Left: each profile that has calls, and the quick calls. Right: the
 * selected profile's calls as a timeline, newest first; a call opens in
 * place to its full record, rendered by the same `<ThreadView>` and
 * projection the live view uses — not a second rendering path.
 *
 * A profile is reusable help, not a story (ADR-0048), so this grouping is
 * not a thread and offers no "Continue thread", no assignment and no
 * thread memory. Those wait for the thread entity of
 * `docs/specs/2026-10-16-profiles-threads-and-session-launch.md`.
 */
export function HistoryPage({ initialSessionId = null }: HistoryPageProps = {}) {
  const t = useTranslations();
  const locale = useLocale();
  const { sessions, loading, refresh } = useSessionHistory();
  const { profiles } = useProfiles();
  const grouped = useMemo(() => groupSessionsByProfile(sessions, profiles), [sessions, profiles]);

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

  // First selection, once the sessions are in: the group holding the named
  // call, else the most recently used profile (its newest call open), else
  // the newest quick call.
  useEffect(() => {
    if (selection !== null || sessions.length === 0) return;
    const named = initialSessionId
      ? sessions.find((session) => session.sessionId === initialSessionId)
      : undefined;
    const target = named ?? grouped.profiles[0]?.calls[0] ?? grouped.quickCalls[0];
    if (!target) return;
    const group = grouped.profiles.find((candidate) =>
      candidate.calls.some((call) => call.sessionId === target.sessionId),
    );
    setSelection(
      group
        ? { kind: "profile", slug: group.slug }
        : { kind: "quick", sessionId: target.sessionId },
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

  const selectedGroup =
    selection?.kind === "profile"
      ? grouped.profiles.find((group) => group.slug === selection.slug)
      : undefined;
  const selectedQuick =
    selection?.kind === "quick"
      ? grouped.quickCalls.find((session) => session.sessionId === selection.sessionId)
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
        </div>

        {sessions.length === 0 ? (
          <p className={styles.hint}>{t("history.empty")}</p>
        ) : (
          <div className={styles.groupList}>
            {grouped.profiles.length > 0 && (
              <>
                <h2 className={styles.kicker}>{t("history.byProfile")}</h2>
                <ul className={styles.rows}>
                  {grouped.profiles.map((group) => (
                    <li key={group.slug}>
                      <ProfileRow
                        group={group}
                        locale={locale}
                        selected={selectedGroup?.slug === group.slug}
                        onSelect={() => {
                          setSelection({ kind: "profile", slug: group.slug });
                          setOpenCallId(group.calls[0]?.sessionId ?? null);
                        }}
                      />
                    </li>
                  ))}
                </ul>
              </>
            )}
            {grouped.quickCalls.length > 0 && (
              <>
                <h2 className={styles.kicker}>{t("history.quickCalls")}</h2>
                <ul className={styles.rows}>
                  {grouped.quickCalls.map((session) => (
                    <li key={session.sessionId}>
                      <button
                        type="button"
                        className={`${styles.row} ${styles.quickRow}`}
                        aria-pressed={selectedQuick?.sessionId === session.sessionId}
                        onClick={() => {
                          setSelection({ kind: "quick", sessionId: session.sessionId });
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
        {selectedGroup && (
          <>
            <header className={styles.detailHeader}>
              <div className={styles.detailTitleBlock}>
                <h2 className={styles.detailTitle}>{selectedGroup.name}</h2>
                <p className={styles.mono}>
                  {t("history.profileMeta", {
                    count: selectedGroup.calls.length,
                    date: formatSessionDate(locale, selectedGroup.since),
                  })}
                </p>
                {!selectedGroup.exists && (
                  <p className={styles.hint}>{t("history.profileDeleted")}</p>
                )}
              </div>
            </header>
            <h3 className={styles.kicker}>{t("history.calls")}</h3>
            <ol className={styles.timeline}>
              {selectedGroup.calls.map((call, index) => (
                <CallCard
                  key={call.sessionId}
                  call={call}
                  latest={index === 0}
                  locale={locale}
                  {...callProps}
                />
              ))}
            </ol>
          </>
        )}
        {selectedQuick && (
          <>
            <header className={styles.detailHeader}>
              <div className={styles.detailTitleBlock}>
                <h2 className={styles.detailTitle}>{t("history.quickCall")}</h2>
                <p className={styles.hint}>{t("history.quickCallNote")}</p>
              </div>
            </header>
            <ol className={styles.timeline}>
              <CallCard call={selectedQuick} latest locale={locale} {...callProps} />
            </ol>
          </>
        )}
      </section>
    </div>
  );
}

function ProfileRow({
  group,
  locale,
  selected,
  onSelect,
}: {
  group: ProfileCalls;
  locale: string;
  selected: boolean;
  onSelect: () => void;
}) {
  const t = useTranslations();
  const toRetry = group.calls.filter((call) => digestAwaitsRetry(call.digest)).length;
  return (
    <button type="button" className={styles.row} aria-pressed={selected} onClick={onSelect}>
      <span className={styles.rowHead}>
        <span className={styles.rowName}>{group.name}</span>
        {toRetry > 0 && (
          <span className={styles.attention}>{t("history.toRetry", { count: toRetry })}</span>
        )}
      </span>
      <span className={styles.mono}>
        {t("history.profileMeta", {
          count: group.calls.length,
          date: formatSessionDate(locale, group.since),
        })}
      </span>
    </button>
  );
}

function CallCard({
  call,
  latest,
  locale,
  openCallId,
  onToggle,
  busy,
  onGenerateDigest,
}: {
  call: SessionSummary;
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
  // Named by when it happened: a call has no title of its own yet, and a
  // number would read as "call N of a story" that a profile is not.
  const label = t("history.callLabel", {
    date: formatSessionDate(locale, call.startedAt),
    time: new Intl.DateTimeFormat(locale, { hour: "2-digit", minute: "2-digit" }).format(
      new Date(call.startedAt),
    ),
  });
  const meta =
    call.endedAt === null
      ? t("history.callOngoing")
      : t("history.callMinutes", { minutes: sessionMinutes(call.startedAt, call.endedAt) });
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

/**
 * An open call, in two sections: its **Summary** (the digest, read from the
 * call's own `digest.md`) and its **Transcript** (the full record through the
 * same `ThreadView` the live panel uses, with a copy button). A summary is
 * Yui's reading of the call; the transcript is what was said, kept so it can
 * be reviewed against that reading.
 */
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
  const locale = useLocale();
  const { events, loading } = useSessionEvents(call.sessionId);
  const [copied, setCopied] = useState(false);

  // Resets the "Copied" mark after a moment, and drops the timer if the card
  // closes first.
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 2000);
    return () => clearTimeout(timer);
  }, [copied]);

  const handleCopy = async (): Promise<void> => {
    const text = threadToText(events, locale, {
      me: t("thread.speakerMe"),
      them: t("thread.speakerThem"),
      assistant: t("thread.speakerAssistant"),
      aboutTheCall: t("panel.aboutTheCall"),
      screenshot: t("thread.screenshotLabel"),
      recap: t("ask.recap"),
    });
    await navigator.clipboard?.writeText(text);
    setCopied(true);
  };

  return (
    <div className={styles.callBody}>
      <SummarySection
        call={call}
        actionKey={actionKey}
        busy={busy}
        onGenerateDigest={onGenerateDigest}
      />

      <section className={styles.section} aria-label={t("history.transcriptTitle")}>
        <div className={styles.sectionHead}>
          <h4 className={styles.sectionTitle}>{t("history.transcriptTitle")}</h4>
          <span className={styles.spacer} />
          {/* The whole call as plain text — the renderer's chrome is not
              selectable (`base.css`), so this is how the words leave the app. */}
          <Button
            type="button"
            variant="ghost"
            disabled={loading || events.length === 0}
            onClick={() => void handleCopy()}
          >
            {copied ? (
              <Check className={styles.chevron} aria-hidden="true" />
            ) : (
              <Copy className={styles.chevron} aria-hidden="true" />
            )}
            {copied ? t("history.copied") : t("history.copyTranscript")}
          </Button>
        </div>
        {loading ? (
          <p className={styles.loadingHint}>
            <YuiFace state="looking" size={28} />
            {t("history.loading")}
          </p>
        ) : (
          <ThreadView events={events} />
        )}
      </section>
    </div>
  );
}

/**
 * The call's summary, by digest state. Text only when the call's own
 * `digest.md` exists; every other state says plainly why there is none and,
 * when a retry is possible, offers it here (the action belongs to the
 * summary, not to the transcript).
 */
function SummarySection({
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
  const { text, loading } = useSessionDigest(call.sessionId, call.digest.status);
  const failed = digestAwaitsRetry(call.digest) || call.digest.status === "failed";
  const title = failed ? t("history.summaryFailedTitle") : t("history.summaryTitle");

  let body: ReactNode;
  if (call.digest.status === "complete") {
    body = loading ? null : text ? (
      <AnswerMarkdown text={text} />
    ) : (
      <p className={styles.sectionHint}>{t("history.summaryNotKept")}</p>
    );
  } else if (call.digest.status === "refused") {
    body = <p className={styles.sectionHint}>{t("history.summaryRefused")}</p>;
  } else if (call.digest.status === "not-started") {
    body = <p className={styles.sectionHint}>{t("history.summaryNotStarted")}</p>;
  } else if (call.digest.status === "pending" && !call.digest.lastError) {
    body = <p className={styles.sectionHint}>{t("history.summaryPending")}</p>;
  } else {
    body = <p className={styles.sectionHint}>{t("history.summaryFailedNote")}</p>;
  }

  return (
    <section
      className={styles.section}
      data-tone={failed ? "warning" : undefined}
      aria-label={title}
    >
      <div className={styles.sectionHead}>
        <h4 className={styles.sectionTitle}>{title}</h4>
        <span className={styles.spacer} />
        {actionKey && (
          <Button type="button" variant="secondary" disabled={busy} onClick={onGenerateDigest}>
            {t(actionKey)}
          </Button>
        )}
      </div>
      {/* The recorded `lastError` is shown whenever one is on file — failed,
          refused and pending-with-error alike; a `pending` digest with no
          error is genuinely queued and has nothing to report. */}
      {call.digest.lastError && call.digest.status !== "refused" && (
        <p className={styles.digestError}>
          {t("history.digestLastError", { message: call.digest.lastError })}
        </p>
      )}
      {body}
    </section>
  );
}

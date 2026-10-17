import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useLocale, useTranslations } from "@invisible-assistant/i18n";
import { ArrowLeft, ChevronRight, Search } from "lucide-react";
import {
  digestAwaitsRetry,
  QUICK_CALL_SLUG,
  type SessionDigestState,
  type SessionSummary,
} from "@shared/types";
import { formatSessionDate, sessionMinutes } from "@renderer/features/home/session-meta";
import { useProfiles } from "@renderer/features/profiles/use-profiles";
import { ThreadView } from "@renderer/features/thread/thread-view";
import { Button } from "@renderer/ui/button";
import { YuiFace } from "@renderer/ui/yui-face";
import { groupSessionsByProfile, type ProfileCalls } from "./group-sessions";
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

/** What the right pane lists: one profile's calls, or every quick call. */
type Selection = { kind: "profile"; slug: string } | { kind: "quick" };

export interface HistoryPageProps {
  /** A call to open on arrival, with its group. Read once, at mount. */
  initialSessionId?: string | null;
}

/**
 * History, grouped by profile — the layout of Claude Design "App 1 Home v2"'s
 * History screen, with honest names.
 *
 * Left: a search over the calls, each profile that has calls, and one entry
 * for every quick call. Right: the selected group's calls, newest first; a
 * call opens in the same pane to its full record — its summary state and its
 * conversation, rendered by the same `<ThreadView>` and projection the live
 * view uses, not a second rendering path — with a way back to its group.
 *
 * A profile is reusable help, not a story (ADR-0048), so this grouping is
 * not a thread and offers no "Continue thread", no assignment and no thread
 * memory (open commitments, decisions, proposals, preparation). Those wait
 * for the thread entity of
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

  /** The group a call is listed under. */
  const groupOf = useCallback(
    (sessionId: string): Selection => {
      const group = grouped.profiles.find((candidate) =>
        candidate.calls.some((call) => call.sessionId === sessionId),
      );
      return group ? { kind: "profile", slug: group.slug } : { kind: "quick" };
    },
    [grouped],
  );

  // First selection, once the sessions are in: the group holding the named
  // call (opened), else the most recently used profile, else the quick calls.
  useEffect(() => {
    if (selection !== null || sessions.length === 0) return;
    const named = initialSessionId
      ? sessions.find((session) => session.sessionId === initialSessionId)
      : undefined;
    if (named) {
      setSelection(groupOf(named.sessionId));
      return;
    }
    const first = grouped.profiles[0];
    setSelection(first ? { kind: "profile", slug: first.slug } : { kind: "quick" });
  }, [selection, sessions, grouped, initialSessionId, groupOf]);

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

  const profileName = (slug: string): string =>
    grouped.profiles.find((group) => group.slug === slug)?.name ?? slug;
  const callTitle = (call: SessionSummary): string =>
    call.profileSlug === QUICK_CALL_SLUG
      ? t("history.quickCallOn", { date: formatSessionDate(locale, call.startedAt) })
      : t("history.callLabel", {
          date: formatSessionDate(locale, call.startedAt),
          time: new Intl.DateTimeFormat(locale, { hour: "2-digit", minute: "2-digit" }).format(
            new Date(call.startedAt),
          ),
        });
  const callLength = (call: SessionSummary): string =>
    call.endedAt === null
      ? t("history.callOngoing")
      : t("history.callMinutes", { minutes: sessionMinutes(call.startedAt, call.endedAt) });
  const groupName = (call: SessionSummary): string =>
    call.profileSlug === QUICK_CALL_SLUG ? t("history.quickCalls") : profileName(call.profileSlug);

  // A search over what a call is known by today: its group's name and its
  // date. Transcripts and answers are not searched — they are loaded per call.
  const needle = query.trim().toLowerCase();
  const results =
    needle === ""
      ? []
      : [...sessions]
          .sort((a, b) => b.startedAt - a.startedAt)
          .filter((call) => `${groupName(call)} ${callTitle(call)}`.toLowerCase().includes(needle));

  const selectedGroup =
    selection?.kind === "profile"
      ? grouped.profiles.find((group) => group.slug === selection.slug)
      : undefined;
  const quickSelected = selection?.kind === "quick";
  const openCall = openCallId
    ? sessions.find((session) => session.sessionId === openCallId)
    : undefined;

  const openFromList = (call: SessionSummary): void => {
    setSelection(groupOf(call.sessionId));
    setOpenCallId(call.sessionId);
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

  const callRow = (call: SessionSummary, showGroup: boolean) => (
    <li key={call.sessionId}>
      <button type="button" className={styles.callRow} onClick={() => openFromList(call)}>
        <span className={styles.callText}>
          <span className={styles.callTitle}>{callTitle(call)}</span>
          <span className={styles.callMeta}>
            {showGroup ? `${groupName(call)} · ${callLength(call)}` : callLength(call)}
          </span>
        </span>
        <span className={styles.badge} data-status={call.digest.status}>
          {t(digestStatusKey(call.digest))}
        </span>
        <ChevronRight className={styles.chevron} aria-hidden="true" />
      </button>
    </li>
  );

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
          {sessions.length > 0 && (
            <label className={styles.search}>
              <Search className={styles.searchIcon} aria-hidden="true" />
              <input
                type="search"
                value={query}
                placeholder={t("history.searchPlaceholder")}
                aria-label={t("history.searchPlaceholder")}
                onChange={(event) => setQuery(event.target.value)}
              />
            </label>
          )}
        </div>

        {sessions.length === 0 ? (
          <p className={styles.hint}>{t("history.empty")}</p>
        ) : needle !== "" ? (
          <div className={styles.groupList}>
            <h2 className={styles.kicker}>{t("history.results", { count: results.length })}</h2>
            {results.length === 0 ? (
              <p className={styles.hint}>{t("history.noResults")}</p>
            ) : (
              <ul className={styles.rows}>
                {results.map((call) => (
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
                      <span className={styles.rowMeta}>{groupName(call)}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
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
                        selected={selectedGroup?.slug === group.slug}
                        onSelect={() => {
                          setSelection({ kind: "profile", slug: group.slug });
                          setOpenCallId(null);
                        }}
                      />
                    </li>
                  ))}
                </ul>
              </>
            )}
            {grouped.quickCalls.length > 0 && (
              <button
                type="button"
                className={`${styles.row} ${styles.quickRow}`}
                aria-pressed={quickSelected}
                onClick={() => {
                  setSelection({ kind: "quick" });
                  setOpenCallId(null);
                }}
              >
                <span className={styles.rowHead}>
                  <span className={styles.rowName}>{t("history.quickCalls")}</span>
                  <span className={styles.count}>{grouped.quickCalls.length}</span>
                </span>
                <span className={styles.rowMeta}>{t("history.quickCallNote")}</span>
              </button>
            )}
          </div>
        )}
      </nav>

      <section className={styles.detail} aria-label={t("history.calls")}>
        {openCall ? (
          <CallDetail
            call={openCall}
            title={callTitle(openCall)}
            meta={`${formatSessionDate(locale, openCall.startedAt)} · ${callLength(openCall)} · ${groupName(openCall)}`}
            backLabel={groupName(openCall)}
            onBack={() => {
              setSelection(groupOf(openCall.sessionId));
              setOpenCallId(null);
            }}
            busy={generating || bulkQueue.includes(openCall.sessionId)}
            onGenerateDigest={() => void handleGenerateDigest(openCall.sessionId)}
          />
        ) : selectedGroup ? (
          <>
            <header className={styles.detailHeader}>
              <h2 className={styles.detailTitle}>{selectedGroup.name}</h2>
              <p className={styles.detailMeta}>
                {t("history.profileMeta", {
                  count: selectedGroup.calls.length,
                  date: formatSessionDate(locale, selectedGroup.since),
                })}
              </p>
              {!selectedGroup.exists && (
                <p className={styles.hint}>{t("history.profileDeleted")}</p>
              )}
            </header>
            <h3 className={styles.detailKicker}>{t("history.calls")}</h3>
            <ul className={styles.callList}>
              {selectedGroup.calls.map((call) => callRow(call, false))}
            </ul>
          </>
        ) : quickSelected && grouped.quickCalls.length > 0 ? (
          <>
            <header className={styles.detailHeader}>
              <h2 className={styles.detailTitle}>{t("history.quickCalls")}</h2>
              <p className={styles.detailDescription}>{t("history.quickCallsDescription")}</p>
            </header>
            <ul className={styles.callList}>
              {grouped.quickCalls.map((call) => callRow(call, false))}
            </ul>
          </>
        ) : null}
      </section>
    </div>
  );
}

function ProfileRow({
  group,
  selected,
  onSelect,
}: {
  group: ProfileCalls;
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
      <span className={styles.rowMeta}>
        {t("history.callCount", { count: group.calls.length })}
      </span>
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
}: {
  call: SessionSummary;
  title: string;
  meta: string;
  backLabel: string;
  onBack: () => void;
  busy: boolean;
  onGenerateDigest: () => void;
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
      <header className={styles.detailHeader}>
        <h2 className={styles.detailTitle}>{title}</h2>
        <p className={styles.detailMeta}>{meta}</p>
      </header>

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

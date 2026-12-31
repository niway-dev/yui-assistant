import { useEffect, useState } from "react";
import { useLocale, useTranslations } from "@invisible-assistant/i18n";
import { Check, ChevronRight, Copy } from "lucide-react";
import { digestAwaitsRetry, type ProfileSummaryDto } from "@shared/types";
import { formatClockTime } from "@renderer/features/thread/format-clock-time";
import { threadToText } from "@renderer/features/thread/thread-transcript";
import { ConfirmDialog } from "@renderer/features/profiles/confirm-dialog";
import { Button } from "@renderer/ui/button";
import { SummarySection, digestActionKey, digestStatusKey } from "./call-record";
import type { CallProps } from "./call-props";
import { useCallText } from "./call-text";
import type { ThreadCalls } from "./group-sessions";
import styles from "./history.module.css";
import { buildThreadDocument } from "./thread-document";

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

type CopyKind = "summaries" | "transcripts";

/**
 * The thread's calls that have no summary to read: failed ones (or waiting
 * for a retry), and `complete` ones with no `digest.md` (summarized before
 * per-call summaries were kept). In thread order. A `complete` call is
 * checked by reading its summary, so the list firms up after a moment.
 */
function useCallsMissingSummary(calls: readonly ThreadCalls["calls"][number][]): string[] {
  const [withoutFile, setWithoutFile] = useState<ReadonlySet<string>>(new Set());
  const key = calls.map((call) => `${call.sessionId}:${call.digest.status}`).join(",");
  useEffect(() => {
    let cancelled = false;
    const complete = calls.filter((call) => call.digest.status === "complete");
    void Promise.all(
      complete.map(async (call) =>
        (await window.api.session.getDigest(call.sessionId)) ? null : call.sessionId,
      ),
    ).then((ids) => {
      if (!cancelled) setWithoutFile(new Set(ids.filter((id): id is string => id !== null)));
    });
    return () => {
      cancelled = true;
    };
    // `key` stands for the calls' ids and statuses.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return calls
    .filter((call) => digestAwaitsRetry(call.digest) || withoutFile.has(call.sessionId))
    .map((call) => call.sessionId);
}

/**
 * One thread: its name (edited in place), its calls oldest first so it reads
 * in order, and each call's summary inline; a call opens on its own page. A thread is a grouping only; the
 * footer says so, and nothing here suggests Yui remembers it.
 */
export function ThreadDetail({
  thread,
  profiles,
  callProps,
  onDeleted,
}: {
  thread: ThreadCalls;
  profiles: readonly ProfileSummaryDto[];
  callProps: CallProps;
  onDeleted: () => void;
}) {
  const t = useTranslations();
  const locale = useLocale();
  const callText = useCallText(profiles);
  const missing = useCallsMissingSummary(thread.calls);
  const [copying, setCopying] = useState<CopyKind | null>(null);
  const [copied, setCopied] = useState<CopyKind | null>(null);
  const [draft, setDraft] = useState(thread.name);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // A rename from elsewhere (or the one just saved) becomes the draft. Decided
  // during render against the last name seen, not in an effect: a mount effect
  // that re-set the draft to `thread.name` could run late, after the person had
  // already cleared the field, and undo the clear (release gate, 2026-10-25).
  const [seenName, setSeenName] = useState(thread.name);
  if (seenName !== thread.name) {
    setSeenName(thread.name);
    setDraft(thread.name);
  }

  const run = async (action: () => Promise<unknown>): Promise<boolean> => {
    setError(null);
    try {
      await action();
      return true;
    } catch (failure) {
      setError(t("history.actionFailed", { message: messageOf(failure) }));
      return false;
    }
  };

  // Resets the "Copied" mark after a moment.
  useEffect(() => {
    if (copied === null) return;
    const timer = setTimeout(() => setCopied(null), 2000);
    return () => clearTimeout(timer);
  }, [copied]);

  const copyThread = async (kind: CopyKind): Promise<void> => {
    setCopying(kind);
    setCopied(null);
    const withTranscripts = kind === "transcripts";
    const labels = {
      me: t("thread.speakerMe"),
      them: t("thread.speakerThem"),
      assistant: t("thread.speakerAssistant"),
      aboutTheCall: t("panel.aboutTheCall"),
      screenshot: t("thread.screenshotLabel"),
      recap: t("ask.recap"),
      part: (index: number, at: number) =>
        t("thread.partResumed", { part: index + 1, time: formatClockTime(locale, at) }),
      numbered: (number: number) => t("speakers.numbered", { number }),
    };
    try {
      const calls = await Promise.all(
        thread.calls.map(async (call) => {
          const { label, profile } = callText(call);
          const [summary, events, speakers] = await Promise.all([
            window.api.session.getDigest(call.sessionId),
            withTranscripts ? window.api.session.getEvents(call.sessionId) : Promise.resolve([]),
            withTranscripts
              ? window.api.sessionSpeakers.get(call.sessionId).catch(() => null)
              : Promise.resolve(null),
          ]);
          return {
            startedAt: call.startedAt,
            heading: `${label} · ${profile}`,
            summary,
            transcript: withTranscripts ? threadToText(events, locale, labels, speakers) : null,
          };
        }),
      );
      const text = buildThreadDocument(
        thread.name,
        calls,
        {
          noSummary: t("history.copyNoSummary"),
          transcriptHeading: t("history.transcriptTitle"),
          noTranscript: t("history.copyNoTranscript"),
        },
        { withTranscripts },
      );
      await navigator.clipboard?.writeText(text);
      setCopied(kind);
    } catch (failure) {
      setError(t("history.actionFailed", { message: messageOf(failure) }));
    } finally {
      setCopying(null);
    }
  };

  const progress = callProps.bulkProgress;
  const copyButton = (kind: CopyKind, label: string) => (
    <Button
      type="button"
      variant="ghost"
      disabled={copying !== null || thread.calls.length === 0}
      onClick={() => void copyThread(kind)}
    >
      {copied === kind ? (
        <Check className={styles.chevron} aria-hidden="true" />
      ) : (
        <Copy className={styles.chevron} aria-hidden="true" />
      )}
      {copied === kind ? t("history.copied") : label}
    </Button>
  );

  const commitName = (): void => {
    const name = draft.trim();
    if (name === "" || name === thread.name) {
      setDraft(thread.name);
      return;
    }
    void run(() => window.api.meetings.rename(thread.slug, name)).then((ok) => {
      if (!ok) setDraft(thread.name);
    });
  };

  return (
    <>
      <header className={styles.detailHeader}>
        <div className={styles.detailTitleBlock}>
          <input
            className={styles.titleInput}
            aria-label={t("history.threadNameLabel")}
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            onBlur={commitName}
            onKeyDown={(event) => {
              if (event.key === "Enter") event.currentTarget.blur();
              if (event.key === "Escape") {
                setDraft(thread.name);
                event.currentTarget.blur();
              }
            }}
          />
          <p className={styles.mono}>{t("history.callCount", { count: thread.calls.length })}</p>
        </div>
        <div className={styles.threadActions}>
          {copyButton("summaries", t("history.copySummaries"))}
          {copyButton("transcripts", t("history.copyWithTranscripts"))}
          {(missing.length > 0 || progress !== null) && (
            <Button
              type="button"
              variant="secondary"
              disabled={progress !== null}
              onClick={() => callProps.onResummarize(missing)}
            >
              {progress !== null
                ? t("history.summarizeMissingRunning", {
                    current: progress.current,
                    total: progress.total,
                  })
                : t("history.summarizeMissing", { count: missing.length })}
            </Button>
          )}
          <Button type="button" variant="danger" onClick={() => setConfirmingDelete(true)}>
            {t("history.deleteThread")}
          </Button>
        </div>
      </header>
      {error && (
        <p className={styles.digestError} role="alert">
          {error}
        </p>
      )}

      {thread.calls.length === 0 ? (
        <p className={styles.hint}>{t("history.threadEmpty")}</p>
      ) : (
        <ol className={styles.timeline}>
          {thread.calls.map((call) => {
            const { label, meta, solo } = callText(call);
            return (
              <li key={call.sessionId} className={styles.timelineItem}>
                <div className={styles.callCard}>
                  <button
                    type="button"
                    className={styles.callHead}
                    onClick={() => callProps.onOpen(call.sessionId)}
                  >
                    <span className={styles.callLabel}>{label}</span>
                    <span className={styles.mono}>{meta}</span>
                    {solo && (
                      <span className={styles.badge} data-testid="history-solo-chip">
                        {t("history.soloChip")}
                      </span>
                    )}
                    <span className={styles.spacer} />
                    <span className={styles.badge}>{t(digestStatusKey(call.digest))}</span>
                    <ChevronRight className={styles.chevron} aria-hidden="true" />
                  </button>
                  <div className={styles.callBody}>
                    <SummarySection
                      call={call}
                      actionKey={digestActionKey(call.digest)}
                      busy={callProps.busy(call.sessionId)}
                      onGenerateDigest={() => callProps.onGenerateDigest(call.sessionId)}
                      onSummarizeAgain={() => callProps.onResummarize([call.sessionId])}
                    />
                    <div className={styles.cardActions}>
                      <Button
                        type="button"
                        variant="ghost"
                        onClick={() =>
                          void run(() => window.api.session.assignMeeting([call.sessionId], null))
                        }
                      >
                        {t("history.removeFromThread")}
                      </Button>
                    </div>
                  </div>
                </div>
              </li>
            );
          })}
        </ol>
      )}

      <p className={styles.footerNote}>{t("history.threadFooter")}</p>

      {confirmingDelete && (
        <ConfirmDialog
          title={t("history.deleteThreadTitle")}
          description={t("history.deleteThreadBody")}
          confirmLabel={t("history.deleteThreadConfirm")}
          onCancel={() => setConfirmingDelete(false)}
          onConfirm={() => {
            setConfirmingDelete(false);
            void run(() => window.api.meetings.delete(thread.slug)).then((ok) => {
              if (ok) onDeleted();
            });
          }}
        />
      )}
    </>
  );
}

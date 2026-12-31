import { useEffect, useState, type ReactNode } from "react";
import { useLocale, useTranslations } from "@invisible-assistant/i18n";
import { Check, Copy } from "lucide-react";
import {
  digestAwaitsRetry,
  type SessionDigestState,
  type SessionEvent,
  type SessionSummary,
} from "@shared/types";
import { AnswerMarkdown } from "@renderer/features/thread/answer-markdown";
import { formatClockTime } from "@renderer/features/thread/format-clock-time";
import { threadToText } from "@renderer/features/thread/thread-transcript";
import { ThreadView } from "@renderer/features/thread/thread-view";
import { useSessionSpeakers } from "@renderer/features/thread/use-session-speakers";
import { Button } from "@renderer/ui/button";
import { YuiFace } from "@renderer/ui/yui-face";
import styles from "./history.module.css";
import { useSessionDigest } from "./use-session-history";

export type DigestStatusMessageKey =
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
export function digestStatusKey(digest: SessionDigestState): DigestStatusMessageKey {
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
export function digestActionKey(
  digest: SessionDigestState,
): "history.generateDigestButton" | "history.retryDigestButton" | null {
  if (digest.status === "failed" || digest.status === "refused") {
    return "history.generateDigestButton";
  }
  if (digest.status === "pending" && digest.lastError) return "history.retryDigestButton";
  return null;
}

/**
 * What was said on the call, through the live view's `ThreadView`, with a
 * copy button. The copy is the whole call (`events`, answers included);
 * only the display is narrowed to `shown`, so the answers can live in their
 * own section without being lost from the copied text.
 */
export function TranscriptSection({
  events,
  shown,
  loading,
  collapsible = false,
  sessionId = null,
}: {
  events: readonly SessionEvent[];
  shown: readonly SessionEvent[];
  loading: boolean;
  /** Starts closed behind Show/Hide (the Call replay already shows the words above it). */
  collapsible?: boolean;
  /** Loads the call's `speakers.json` read-only (ADR-0096) for labels and copy. */
  sessionId?: string | null;
}) {
  const t = useTranslations();
  const locale = useLocale();
  const { speakers } = useSessionSpeakers(sessionId);
  const [copied, setCopied] = useState(false);
  const [open, setOpen] = useState(!collapsible);
  // Resets the "Copied" mark after a moment, and drops the timer if the card
  // closes first.
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 2000);
    return () => clearTimeout(timer);
  }, [copied]);

  const handleCopy = async (): Promise<void> => {
    const text = threadToText(
      events,
      locale,
      {
        me: t("thread.speakerMe"),
        them: t("thread.speakerThem"),
        assistant: t("thread.speakerAssistant"),
        aboutTheCall: t("panel.aboutTheCall"),
        screenshot: t("thread.screenshotLabel"),
        recap: t("ask.recap"),
        part: (index: number, at: number) =>
          t("thread.partResumed", { part: index + 1, time: formatClockTime(locale, at) }),
        numbered: (number: number) => t("speakers.numbered", { number }),
      },
      speakers,
    );
    await navigator.clipboard?.writeText(text);
    setCopied(true);
  };

  return (
    <section
      className={`${styles.section} ${styles.scrollCard}`}
      aria-label={t("history.transcriptTitle")}
    >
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
        {collapsible && (
          <Button
            type="button"
            variant="ghost"
            aria-expanded={open}
            onClick={() => setOpen((v) => !v)}
          >
            {open ? t("history.hideTranscript") : t("history.showTranscript")}
          </Button>
        )}
      </div>
      {!open ? null : loading ? (
        <p className={styles.loadingHint}>
          <YuiFace state="looking" size={28} />
          {t("history.loading")}
        </p>
      ) : (
        <ThreadView events={shown} speakers={speakers} />
      )}
    </section>
  );
}

/**
 * The call's summary, by digest state. Text only when the call's own
 * `digest.md` exists; every other state says plainly why there is none and,
 * when a retry is possible, offers it here (the action belongs to the
 * summary, not to the transcript).
 */
export function SummarySection({
  call,
  actionKey,
  busy,
  onGenerateDigest,
  onSummarizeAgain,
  collapsible = false,
}: {
  call: SessionSummary;
  actionKey: ReturnType<typeof digestActionKey>;
  busy: boolean;
  onGenerateDigest: () => void;
  onSummarizeAgain: () => void;
  /** Starts closed behind Show/Hide summary (the call page shows the recap first, ADR-0082). */
  collapsible?: boolean;
}) {
  const t = useTranslations();
  const [open, setOpen] = useState(!collapsible);
  const { text, loading } = useSessionDigest(call.sessionId, call.digest.status);
  // Summarized before per-call summaries were kept: nothing on disk to show,
  // so the way forward is a fresh summary, not a dead-end note.
  const canSummarizeAgain = call.digest.status === "complete" && !loading && !text;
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
        {canSummarizeAgain && (
          <Button type="button" variant="secondary" disabled={busy} onClick={onSummarizeAgain}>
            {t("history.summarizeAgain")}
          </Button>
        )}
        {collapsible && (
          <Button
            type="button"
            variant="ghost"
            aria-expanded={open}
            onClick={() => setOpen((value) => !value)}
          >
            {open ? t("history.hideSummary") : t("history.showSummary")}
          </Button>
        )}
      </div>
      {/* The recorded `lastError` is shown whenever one is on file — failed,
          refused and pending-with-error alike; a `pending` digest with no
          error is genuinely queued and has nothing to report. */}
      {open && call.digest.lastError && call.digest.status !== "refused" && (
        <p className={styles.digestError}>
          {t("history.digestLastError", { message: call.digest.lastError })}
        </p>
      )}
      {open && body}
    </section>
  );
}

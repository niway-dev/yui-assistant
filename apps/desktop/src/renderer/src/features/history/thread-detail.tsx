import { useEffect, useState } from "react";
import { useTranslations } from "@invisible-assistant/i18n";
import { ChevronDown, ChevronUp } from "lucide-react";
import type { ProfileSummaryDto } from "@shared/types";
import { ConfirmDialog } from "@renderer/features/profiles/confirm-dialog";
import { Button } from "@renderer/ui/button";
import { SummarySection, TranscriptSection, digestActionKey, digestStatusKey } from "./call-record";
import type { CallProps } from "./call-props";
import { useCallText } from "./call-text";
import type { ThreadCalls } from "./group-sessions";
import styles from "./history.module.css";

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * One thread: its name (edited in place), its calls oldest first so it reads
 * in order, and each call's summary inline. A thread is a grouping only; the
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
  const callText = useCallText(profiles);
  const [draft, setDraft] = useState(thread.name);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // A rename from elsewhere (or the one just saved) becomes the draft.
  useEffect(() => setDraft(thread.name), [thread.name]);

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
        <Button type="button" variant="danger" onClick={() => setConfirmingDelete(true)}>
          {t("history.deleteThread")}
        </Button>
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
            const open = callProps.openCallId === call.sessionId;
            const { label, meta } = callText(call);
            return (
              <li key={call.sessionId} className={styles.timelineItem}>
                <div className={styles.callCard} data-open={open || undefined}>
                  <button
                    type="button"
                    className={styles.callHead}
                    aria-expanded={open}
                    onClick={() => callProps.onToggle(call.sessionId)}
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
                  <div className={styles.callBody}>
                    <SummarySection
                      call={call}
                      actionKey={digestActionKey(call.digest)}
                      busy={callProps.busy(call.sessionId)}
                      onGenerateDigest={() => callProps.onGenerateDigest(call.sessionId)}
                    />
                    {open && <TranscriptSection call={call} />}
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

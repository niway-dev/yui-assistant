import { useMemo, useState } from "react";
import { useTranslations } from "@invisible-assistant/i18n";
import { ChevronDown, ChevronUp } from "lucide-react";
import type { MeetingDto, ProfileSummaryDto, SessionSummary } from "@shared/types";
import { ConfirmDialog } from "@renderer/features/profiles/confirm-dialog";
import { Button } from "@renderer/ui/button";
import { CallRecord, digestActionKey, digestStatusKey } from "./call-record";
import type { CallProps } from "./call-props";
import { useCallText } from "./call-text";
import { isShortCall } from "./group-sessions";
import styles from "./history.module.css";
import { AddToThreadDialog } from "./thread-dialogs";

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * "Not in a thread": every call that belongs to no thread, newest first, with
 * the tools to tidy them — select, add to a thread, delete. Short calls are
 * hidden by default (most are tests or mis-starts) and the count of what is
 * hidden is always shown, so nothing disappears silently.
 */
export function UnassignedView({
  calls,
  hasAnySession,
  threads,
  profiles,
  keepVisibleId,
  callProps,
}: {
  calls: readonly SessionSummary[];
  hasAnySession: boolean;
  threads: readonly MeetingDto[];
  profiles: readonly ProfileSummaryDto[];
  /** A call named on arrival is never hidden by the short-call filter. */
  keepVisibleId: string | null;
  callProps: CallProps;
}) {
  const t = useTranslations();
  const callText = useCallText(profiles);
  const [hideShort, setHideShort] = useState(true);
  const [checked, setChecked] = useState<ReadonlySet<string>>(new Set());
  const [picking, setPicking] = useState(false);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const visible = useMemo(
    () =>
      hideShort
        ? calls.filter((call) => call.sessionId === keepVisibleId || !isShortCall(call))
        : calls,
    [calls, hideShort, keepVisibleId],
  );
  const hiddenCount = calls.length - visible.length;
  // Only calls that are on screen count as selected: a checked call that a
  // filter then hides must not be deleted unseen.
  const checkedIds = visible.filter((call) => checked.has(call.sessionId)).map((c) => c.sessionId);
  const allChecked = visible.length > 0 && checkedIds.length === visible.length;

  const toggleChecked = (sessionId: string): void => {
    setChecked((current) => {
      const next = new Set(current);
      if (!next.delete(sessionId)) next.add(sessionId);
      return next;
    });
  };

  const run = async (action: () => Promise<unknown>): Promise<void> => {
    setError(null);
    try {
      await action();
      setChecked(new Set());
    } catch (failure) {
      setError(t("history.actionFailed", { message: messageOf(failure) }));
    }
  };

  return (
    <>
      <header className={styles.detailHeader}>
        <div className={styles.detailTitleBlock}>
          <h2 className={styles.detailTitle}>{t("history.unassignedName")}</h2>
          <p className={styles.hint}>{t("history.unassignedHint")}</p>
        </div>
      </header>

      <div className={styles.toolbar}>
        <label className={styles.toggle}>
          <input
            type="checkbox"
            checked={hideShort}
            onChange={(event) => setHideShort(event.target.checked)}
          />
          {t("history.hideShort")}
        </label>
        {hiddenCount > 0 && (
          <span className={styles.mono}>{t("history.hiddenCount", { count: hiddenCount })}</span>
        )}
        <span className={styles.spacer} />
        {visible.length > 0 && (
          <Button
            type="button"
            variant="ghost"
            onClick={() =>
              setChecked(allChecked ? new Set() : new Set(visible.map((call) => call.sessionId)))
            }
          >
            {allChecked
              ? t("history.clearSelection")
              : t("history.selectAllShown", { count: visible.length })}
          </Button>
        )}
      </div>

      {checkedIds.length > 0 && (
        <div className={styles.toolbar} role="toolbar" aria-label={t("history.selectionToolbar")}>
          <span className={styles.selectedCount}>
            {t("history.selectedCount", { count: checkedIds.length })}
          </span>
          <span className={styles.spacer} />
          <Button type="button" variant="secondary" onClick={() => setPicking(true)}>
            {t("history.addToThread")}
          </Button>
          <Button type="button" variant="danger" onClick={() => setConfirmingDelete(true)}>
            {t("history.deleteCalls")}
          </Button>
        </div>
      )}
      {error && (
        <p className={styles.digestError} role="alert">
          {error}
        </p>
      )}

      {calls.length === 0 ? (
        <p className={styles.hint}>
          {hasAnySession ? t("history.unassignedEmpty") : t("history.empty")}
        </p>
      ) : (
        <ul className={styles.callList}>
          {visible.map((call) => {
            const open = callProps.openCallId === call.sessionId;
            const { label, meta } = callText(call);
            return (
              <li key={call.sessionId}>
                <div className={styles.callCard} data-open={open || undefined}>
                  <div className={styles.callHeadRow}>
                    <input
                      type="checkbox"
                      className={styles.callCheck}
                      aria-label={t("history.selectCall", { label })}
                      checked={checked.has(call.sessionId)}
                      onChange={() => toggleChecked(call.sessionId)}
                    />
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
                  </div>
                  {open && (
                    <CallRecord
                      call={call}
                      actionKey={digestActionKey(call.digest)}
                      busy={callProps.busy(call.sessionId)}
                      onGenerateDigest={() => callProps.onGenerateDigest(call.sessionId)}
                      onSummarizeAgain={() => callProps.onResummarize([call.sessionId])}
                    />
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {picking && (
        <AddToThreadDialog
          threads={threads}
          onCancel={() => setPicking(false)}
          onPick={(slug) => {
            setPicking(false);
            void run(() => window.api.session.assignMeeting(checkedIds, slug));
          }}
          onCreate={(name) => {
            setPicking(false);
            void run(async () => {
              const meeting = await window.api.meetings.create(name);
              await window.api.session.assignMeeting(checkedIds, meeting.slug);
            });
          }}
        />
      )}
      {confirmingDelete && (
        <ConfirmDialog
          title={t("history.deleteCallsTitle", { count: checkedIds.length })}
          description={t("history.deleteCallsBody")}
          confirmLabel={t("history.deleteConfirm")}
          onCancel={() => setConfirmingDelete(false)}
          onConfirm={() => {
            setConfirmingDelete(false);
            void run(() => window.api.session.delete(checkedIds));
          }}
        />
      )}
    </>
  );
}

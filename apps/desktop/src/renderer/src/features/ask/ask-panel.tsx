import { useEffect, useState, type ReactNode } from "react";
import { useTranslations } from "@invisible-assistant/i18n";
import { PenLine } from "lucide-react";
import { useSession } from "@renderer/features/session/session-context";
import { Button } from "@renderer/ui/button";
import { TextField } from "@renderer/ui/text-field";
import styles from "./ask-panel.module.css";
import { useAsk } from "./use-ask";

/**
 * D15: "a single entry point for asking." Composes the current session
 * (`useSession`) with `useAsk`'s live streaming state. On a real `done`,
 * this component's own transient preview is irrelevant almost immediately —
 * the main process has already appended a completed `ask` event to the
 * session log and broadcast it exactly like a manual screenshot does, so the
 * real answer appears in `<ThreadView>` via `useThreadEvents()`'s existing
 * broadcast subscription. This panel never writes to the thread itself.
 *
 * There is no profile picker here, and there used to be one: a session
 * carries exactly one profile by construction (Home refuses to start
 * without choosing one), so asking against any other profile is incoherent
 * under this design — it would answer using material the running session
 * never chose. The picker also could not see a profile created after this
 * long-lived, mount-once window first fetched its list, and silently missed
 * it for the rest of the app's run. `currentSession.profileSlug` has neither
 * problem: it is the one profile this session actually uses, and it follows
 * `useSession()`'s own live broadcast rather than a one-time fetch.
 */
export interface AskPanelProps {
  /** Phase 9: true while no session is active — an Ask that completed would otherwise fail to persist its answer (`SessionManager.eventLog.append` requires an active session), so this panel refuses to submit rather than surface that as a confusing late error. */
  disabled?: boolean;
  /** Already-translated prompt for the question field — the session panel names the surface it asks about; the base app's own wording is the default. */
  placeholder?: string;
  /**
   * Rendered inside the composer, immediately before Ask.
   *
   * The panel's Capture belongs there rather than beside the composer: the
   * design doc's composer is one control reading "pen · input · Capture ·
   * Ask" (§8), and a Capture sitting outside the field would read as a
   * property of the panel instead of as something you do to the question you
   * are about to ask.
   */
  trailing?: ReactNode;
}

export function AskPanel({ disabled = false, placeholder, trailing }: AskPanelProps = {}) {
  const t = useTranslations();
  const { currentSession } = useSession();
  const { state, ask, resolvePending } = useAsk();
  const [question, setQuestion] = useState("");

  // `null` with no session active — including the brief window before
  // `SessionProvider`'s own initial `session.getCurrent()` read resolves.
  // "With no session there is no ask" (this panel only renders during one
  // anyway), so that gap disables the composer honestly rather than leaving
  // it looking submittable and having `submit` silently no-op.
  const profileSlug = currentSession?.profileSlug ?? null;
  const isAsking = state.status === "streaming" || state.status === "context-incomplete";
  const isDisabled = disabled || profileSlug === null;

  // The `askAboutTheCall` global shortcut (spec
  // `2026-09-07-ask-about-the-call-design.md`): main already substitutes the
  // instruction for a `null` question, so all this subscriber does is run
  // the ask this panel already knows how to run, against the session's own
  // profile. Ignored while an ask is already streaming — a held shortcut
  // fires the broadcast repeatedly, and without this guard each press would
  // stack another ask on the same conversation. Deliberately does not touch
  // the composer's focus: a global shortcut never moves focus into a window
  // the person did not click into — they asked to be told, not to type.
  // Re-subscribes whenever `profileSlug`/`isAsking` change so the listener's
  // closure is never stale.
  useEffect(
    () =>
      window.api.ask.onAskAboutTheCall(() => {
        if (isAsking || !profileSlug) return;
        ask(profileSlug, null);
      }),
    [ask, profileSlug, isAsking],
  );

  const submit = (): void => {
    if (isDisabled || !profileSlug || question.trim().length === 0 || isAsking) return;
    ask(profileSlug, question.trim());
    setQuestion("");
  };

  return (
    <section className={styles.panel}>
      <div className={styles.row}>
        <PenLine className={styles.pen} aria-hidden="true" />
        <TextField
          value={question}
          onChange={(event) => setQuestion(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !event.shiftKey) {
              event.preventDefault();
              submit();
            }
          }}
          placeholder={placeholder ?? t("ask.questionPlaceholder")}
          disabled={isDisabled}
        />
        {trailing}
        <Button
          type="button"
          variant="primary"
          disabled={isDisabled || isAsking || question.trim().length === 0}
          onClick={submit}
        >
          {isAsking ? t("ask.asking") : t("ask.submit")}
        </Button>
      </div>

      {state.status === "streaming" && state.toolCalls.length > 0 && (
        <p className={styles.notice}>{t("ask.toolCallNotice")}</p>
      )}
      {state.status === "streaming" && state.text.length > 0 && (
        <p className={styles.preview} data-testid="ask-preview">
          {state.text}
        </p>
      )}
      {state.status === "refused" && state.message && (
        <p className={styles.refused}>{t("ask.refused", { reason: state.message })}</p>
      )}
      {state.status === "error" && state.message && (
        <p className={styles.error}>{t("ask.error", { message: state.message })}</p>
      )}
      {state.status === "context-incomplete" && (
        <div className={styles.notice} role="alert">
          <p>
            {t("ask.contextIncomplete", {
              count: state.pendingSegments,
              reason: state.message ?? "",
            })}
          </p>
          <Button type="button" variant="secondary" onClick={() => resolvePending("wait")}>
            {t("ask.keepWaiting")}
          </Button>
          <Button type="button" variant="primary" onClick={() => resolvePending("proceed")}>
            {t("ask.answerNow")}
          </Button>
          <Button type="button" variant="secondary" onClick={() => resolvePending("cancel")}>
            {t("ask.cancel")}
          </Button>
        </div>
      )}
      {state.status === "cancelled" && <p className={styles.notice}>{t("ask.cancelled")}</p>}
    </section>
  );
}

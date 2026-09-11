import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslations } from "@invisible-assistant/i18n";
import { BookOpenText, Camera, ImagePlus, PenLine } from "lucide-react";
import { useSession } from "@renderer/features/session/session-context";
import { Button } from "@renderer/ui/button";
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
   * Lets the live thread own the in-flight exchange. The composer reports the
   * question the moment it is sent and the answer as it streams; it renders
   * neither itself. A growing preview inside the composer pushed the whole
   * footer up mid-answer, which is exactly the movement a fixed panel viewport
   * exists to prevent.
   */
  onPendingAskChange?(pending: PendingAsk | null): void;
}

export interface PendingAsk {
  /** `null` for the no-text "about the call" shortcut, exactly as `AskEvent.question` records it. */
  question: string | null;
  /** Empty until the first token arrives. */
  answer: string;
  /**
   * `true` once the provider has finished: the text is final, but the
   * durable event has not necessarily been written and broadcast yet. The
   * thread keeps a settled row on screen until that event replaces it, so an
   * answer never blinks out between "done" and "saved" — and never vanishes
   * at all if the save fails.
   */
  settled: boolean;
}

export function AskPanel({
  disabled = false,
  placeholder,
  onPendingAskChange,
}: AskPanelProps = {}) {
  const t = useTranslations();
  const { currentSession } = useSession();
  const { state, ask, resolvePending } = useAsk();
  const [question, setQuestion] = useState("");
  // What the in-flight ask asked, kept so the thread can show it while the
  // answer streams. An object rather than a bare string because `null` is a
  // legitimate question (the "about the call" shortcut types nothing) and
  // must be distinguishable from "nothing in flight".
  const [inFlight, setInFlight] = useState<{ question: string | null } | null>(null);
  // The capture bridge resolves before `useAsk` has entered its streaming
  // state. Keep that small gap single-flight too: a held global shortcut must
  // not create two screenshots/asks before the first request reaches main.
  const captureInFlight = useRef(false);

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
        // Recorded like any other ask, or the thread would show this
        // answer streaming under whatever was typed last time — or not at
        // all, when it is the first question of the session.
        setInFlight({ question: null });
        ask(profileSlug, null, "context");
      }),
    [ask, profileSlug, isAsking],
  );

  const submit = (mode: "context" | "general" = "general"): void => {
    if (isDisabled || !profileSlug || question.trim().length === 0 || isAsking) return;
    const submittedQuestion = question.trim();
    setInFlight({ question: submittedQuestion });
    ask(profileSlug, submittedQuestion, mode);
    setQuestion("");
  };

  const analyzeScreen = useCallback((): void => {
    if (isDisabled || !profileSlug || isAsking || captureInFlight.current) return;
    captureInFlight.current = true;
    void window.api.thread
      .captureScreenshotForAsk()
      .then(
        (captured) => {
          if (!captured) return;
          const instruction =
            question.trim() ||
            "Analyze this screen. State what matters, identify the task or problem, and give concrete next steps. If it is code, explain the issue and propose a fix step by step.";
          setInFlight({ question: instruction });
          ask(profileSlug, instruction, "general", captured.imageRef);
          setQuestion("");
        },
        // Capturing can fail because the operating system revoked screen
        // permission between questions. There is no Ask to surface then; keep
        // the composer usable rather than leaving an unhandled rejection.
        () => undefined,
      )
      .finally(() => {
        captureInFlight.current = false;
      });
  }, [ask, isAsking, isDisabled, profileSlug, question]);

  useEffect(() => window.api.ask.onAnalyzeScreen(analyzeScreen), [analyzeScreen]);

  // The deliberate manual capture the roadmap keeps: a `screen` event that
  // belongs to nobody's question, filed in the thread as a record. It is the
  // only remaining caller of `thread.captureScreenshot` during a session now
  // that Capture and the global shortcut both run a Vision Ask, so removing
  // this control would quietly retire the standalone event with it.
  const saveScreenshot = (): void => {
    if (isDisabled) return;
    void window.api.thread.captureScreenshot();
  };

  // One effect owns the whole report, rather than each call site pushing part
  // of it: the thread's in-flight row must appear, grow and disappear in step
  // with `useAsk`'s real state, and a question set imperatively but cleared by
  // a separate effect is how a stale row survives a failed ask.
  useEffect(() => {
    if (!inFlight) {
      onPendingAskChange?.(null);
      return;
    }
    switch (state.status) {
      case "streaming":
      case "context-incomplete":
        onPendingAskChange?.({ question: inFlight.question, answer: state.text, settled: false });
        return;
      case "done":
        onPendingAskChange?.({ question: inFlight.question, answer: state.text, settled: true });
        return;
      default:
        // Refused, cancelled or failed: nothing was, or will be, written. The
        // row must go, and the next ask must start from a clean slate.
        setInFlight(null);
        onPendingAskChange?.(null);
    }
  }, [inFlight, onPendingAskChange, state.status, state.text]);

  return (
    <section className={styles.panel}>
      <div className={styles.row}>
        <PenLine className={styles.pen} aria-hidden="true" />
        <input
          value={isAsking ? "" : question}
          onChange={(event) => setQuestion(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !(event.metaKey || event.ctrlKey)) {
              event.preventDefault();
              submit("general");
            }
          }}
          placeholder={
            isAsking ? t("ask.processing") : (placeholder ?? t("ask.questionPlaceholder"))
          }
          disabled={isDisabled || isAsking}
        />
        <Button
          type="button"
          variant="ghost"
          iconOnly
          aria-label={t("panel.saveScreenshot")}
          title={t("panel.saveScreenshot")}
          disabled={isDisabled}
          onClick={saveScreenshot}
        >
          <ImagePlus size={15} aria-hidden="true" />
        </Button>
        <Button
          type="button"
          variant="ghost"
          disabled={isDisabled || isAsking}
          onClick={analyzeScreen}
        >
          <Camera size={15} aria-hidden="true" />
          {t("panel.capture")}
        </Button>
        <Button
          type="button"
          variant="primary"
          disabled={isDisabled || isAsking || question.trim().length === 0}
          onClick={() => submit("general")}
        >
          {isAsking ? t("ask.asking") : t("ask.submit")}
        </Button>
      </div>

      <div className={styles.modeSwitch} role="group" aria-label={t("ask.modeLabel")}>
        <Button
          type="button"
          variant="ghost"
          className={styles.modeButton}
          disabled={isDisabled || isAsking}
          onClick={() => submit("context")}
        >
          <BookOpenText size={13} aria-hidden="true" />
          {t("ask.contextMode")}
        </Button>
        <span className={styles.shortcutHint}>{t("ask.shortcuts")}</span>
      </div>

      {state.status === "streaming" && state.toolCalls.length > 0 && (
        <p className={styles.notice}>{t("ask.toolCallNotice")}</p>
      )}
      {/* The streaming answer is not rendered here. It belongs to the thread's
          in-flight row (`onPendingAskChange`), where it grows inside a scroll
          container instead of pushing the composer up the window. */}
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

import { useCallback, useEffect, useRef, useState } from "react";
import type { MutableRefObject } from "react";
import { useTranslations } from "@invisible-assistant/i18n";
import { BookOpenText, Camera, Cpu, ImagePlus, ListChecks, PenLine, Sparkles } from "lucide-react";
import { useSessionAnswerModel } from "@renderer/features/models/use-session-answer-model";
import { useSession } from "@renderer/features/session/session-context";
import { Button } from "@renderer/ui/button";
import { YuiFace } from "@renderer/ui/yui-face";
import {
  ASK_SAVE_FAILED_MESSAGE,
  type AskAction,
  type AskPendingDecision,
} from "@shared/types/ask";
import { sessionKindOf, type FreeSessionsRefusal } from "@shared/types";
import { FreeSessionsRefusal as FreeSessionsRefusalView } from "@renderer/features/free-sessions/free-sessions-refusal";
import { handleFreeSessionsRefusal } from "@renderer/features/free-sessions/gate-store";
import styles from "./ask-panel.module.css";
import { useAsk } from "./use-ask";
import { useRecap } from "./use-recap";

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
  /**
   * The composer owns the single `useAsk` instance, so a request to explain
   * an existing answer — an ask like any other — must run through this
   * instance rather than a second one that would fight over the `ask:chunk`
   * stream (a single active id filters it). On mount this component
   * publishes the imperative function the thread calls to start one.
   */
  explainRequestRef?: MutableRefObject<((parentAskId: string) => void) | null>;
  /**
   * Reports an explain run's genuine failure (`error`/`refused`, not a
   * deliberate cancel), once, carrying the `askId` of the row it was about
   * and the specific failure message (e.g. `SCREENSHOT_UNAVAILABLE`) —
   * fired instead of folding a "failed" state into `PendingAsk` itself, so
   * a terminal failure can never be confused with an ordinary `null`
   * "nothing in flight" report downstream. `Panel` holds it until a new ask
   * starts or the row's own durable explanation lands.
   */
  onExplanationFailed?: (
    parentAskId: string,
    message: string | null,
    code: FreeSessionsRefusal | null,
  ) => void;
  /**
   * The seam the pending row's own Cancel control (`AskBubble`'s `onCancel`,
   * threaded through `ThreadTab`/`ThreadView`) reaches into the composer's
   * `useAsk` instance through — the same imperative-ref pattern
   * `explainRequestRef` already uses, and for the same reason: the composer
   * owns the single live run, so ending it has to go through this instance.
   */
  cancelRequestRef?: MutableRefObject<(() => void) | null>;
  /** The pending-speech decision buttons' own seam, mirroring `cancelRequestRef`. */
  resolvePendingRef?: MutableRefObject<((decision: AskPendingDecision) => void) | null>;
}

export interface PendingAsk {
  /** `null` for the no-text "about the call" shortcut, exactly as `AskEvent.question` records it. */
  question: string | null;
  /** The named action that produced this exchange (spec 2026-09-11 §4). */
  action: AskAction;
  /** Set only for an `explain` ask: the `askId` of the answer being explained. */
  parentAskId?: string;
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
  /**
   * The `askId` `ask:ask` resolved with, mirrored straight from `useAsk`'s
   * own `state.askId` — absent until that round trip settles. `panel.tsx`
   * matches this row against the durable event main eventually writes by
   * this id when both carry one, rather than by `question`/`answer` alone.
   */
  askId?: string;
  /** `true` while a tool call is in flight and no terminal has arrived yet — the pending row renders "Searching your notes…". */
  searching: boolean;
  /** Set while `useAsk`'s status is `context-incomplete`: the pending-speech decision (wait / answer now / cancel) the row offers. Absent otherwise. */
  decision?: { pendingSegments: number; reason: string };
  /** `true` on a settled answer whose durable row could not be written: no event will replace it, so the row says so. */
  unsaved?: boolean;
}

export function AskPanel({
  disabled = false,
  placeholder,
  onPendingAskChange,
  explainRequestRef,
  onExplanationFailed,
  cancelRequestRef,
  resolvePendingRef,
}: AskPanelProps = {}) {
  const t = useTranslations();
  const { currentSession } = useSession();
  const { state, ask, resolvePending, cancel } = useAsk();
  const recap = useRecap();
  const answerModel = useSessionAnswerModel();
  // A sign-in refusal opens the gate over this window; a hard exhaustion is
  // shown inline by the refused row or the recap notice below.
  useEffect(() => {
    if (state.status === "refused" && state.code) handleFreeSessionsRefusal(state.code);
  }, [state.status, state.code]);
  useEffect(() => {
    if (recap.state.status === "refused" && recap.state.code) {
      handleFreeSessionsRefusal(recap.state.code);
    }
  }, [recap.state.status, recap.state.code]);
  const [question, setQuestion] = useState("");
  // What the in-flight ask asked, kept so the thread can show it while the
  // answer streams. An object rather than a bare string because `null` is a
  // legitimate question (the "about the call" shortcut types nothing) and
  // must be distinguishable from "nothing in flight".
  const [inFlight, setInFlight] = useState<{
    question: string | null;
    action: AskAction;
    parentAskId?: string;
  } | null>(null);
  // The capture bridge resolves before `useAsk` has entered its streaming
  // state. Keep that small gap single-flight too: a held global shortcut must
  // not create two screenshots/asks before the first request reaches main.
  const captureInFlight = useRef(false);
  // Set at the start of an Analyze screen attempt and cleared at the start of
  // every send, so a capture failure's message never lingers past the next
  // action the person takes.
  const [captureFailed, setCaptureFailed] = useState(false);

  // `null` with no session active — including the brief window before
  // `SessionProvider`'s own initial `session.getCurrent()` read resolves.
  // "With no session there is no ask" (this panel only renders during one
  // anyway), so that gap disables the composer honestly rather than leaving
  // it looking submittable and having `submit` silently no-op.
  const profileSlug = currentSession?.profileSlug ?? null;
  // Same action and shortcut, honest name: alone there is nobody to assist
  // against, so it answers the person's own words (ADR-0088).
  const solo = sessionKindOf(currentSession?.settings) === "solo";
  const assistLabel = t(solo ? "ask.helpMe" : "ask.assistMe");
  const assistTitle = t(solo ? "ask.helpMeTitle" : "ask.assistMeTitle");
  const isAsking = state.status === "streaming" || state.status === "context-incomplete";
  const isDisabled = disabled || profileSlug === null;
  const hasQuestion = question.trim().length > 0;
  // The primary button's label follows the input, except while a run is in
  // flight: sending clears the input, and the label must not flip to
  // "Assist me" under a typed question that is still being answered.
  const primaryAsks = isAsking ? inFlight?.action === "ask" : hasQuestion;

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
  const assistMe = useCallback((): void => {
    if (isDisabled || !profileSlug || isAsking) return;
    const typed = question.trim().length > 0 ? question.trim() : null;
    setCaptureFailed(false);
    setInFlight({ question: typed, action: "assist-me" });
    ask({ profileSlug, action: "assist-me", question: typed });
    setQuestion("");
  }, [ask, isAsking, isDisabled, profileSlug, question]);

  useEffect(
    () =>
      window.api.ask.onAskAboutTheCall(() => {
        if (isAsking || !profileSlug) return;
        assistMe();
      }),
    [assistMe, profileSlug, isAsking],
  );

  const submit = (mode: "context" | "general" = "context"): void => {
    if (isDisabled || !profileSlug || question.trim().length === 0 || isAsking) return;
    const submittedQuestion = question.trim();
    setCaptureFailed(false);
    setInFlight({ question: submittedQuestion, action: "ask" });
    ask({ profileSlug, action: "ask", question: submittedQuestion, mode });
    setQuestion("");
  };

  const analyzeScreen = useCallback((): void => {
    if (isDisabled || !profileSlug || isAsking || captureInFlight.current) return;
    captureInFlight.current = true;
    setCaptureFailed(false);
    void window.api.thread
      .captureScreenshotForAsk()
      .then(
        (captured) => {
          if (!captured) {
            setCaptureFailed(true);
            return;
          }
          const typed = question.trim().length > 0 ? question.trim() : null;
          setCaptureFailed(false);
          setInFlight({ question: typed, action: "analyze-screen" });
          ask({
            profileSlug,
            action: "analyze-screen",
            question: typed,
            imageRef: captured.imageRef,
          });
          setQuestion("");
        },
        // Capturing can fail because the operating system revoked screen
        // permission between questions. There is no Ask to surface then; keep
        // the composer usable rather than leaving an unhandled rejection.
        () => setCaptureFailed(true),
      )
      .finally(() => {
        captureInFlight.current = false;
      });
  }, [ask, isAsking, isDisabled, profileSlug, question]);

  useEffect(() => window.api.ask.onAnalyzeScreen(analyzeScreen), [analyzeScreen]);

  // The imperative seam the thread calls to run Explain through this one
  // `useAsk` instance (see `AskPanelProps.explainRequestRef`'s doc comment).
  // Guarded exactly like every other entry point above — a disabled composer
  // or one already streaming refuses silently rather than stacking a second
  // run onto the active one.
  useEffect(() => {
    if (!explainRequestRef) return;
    explainRequestRef.current = (parentAskId: string) => {
      if (isDisabled || !profileSlug || isAsking) return;
      setCaptureFailed(false);
      setInFlight({ question: null, action: "explain", parentAskId });
      ask({ profileSlug, action: "explain", question: null, parentAskId });
    };
    return () => {
      explainRequestRef.current = null;
    };
  }, [ask, explainRequestRef, isAsking, isDisabled, profileSlug]);

  // The pending row's Cancel/decision controls, wired through this composer's
  // single `useAsk` instance exactly like `explainRequestRef` above — see
  // `AskPanelProps.cancelRequestRef`/`resolvePendingRef`'s own doc comments.
  useEffect(() => {
    if (!cancelRequestRef) return;
    cancelRequestRef.current = () => cancel();
    return () => {
      cancelRequestRef.current = null;
    };
  }, [cancel, cancelRequestRef]);

  useEffect(() => {
    if (!resolvePendingRef) return;
    resolvePendingRef.current = (decision: AskPendingDecision) => resolvePending(decision);
    return () => {
      resolvePendingRef.current = null;
    };
  }, [resolvePending, resolvePendingRef]);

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
        onPendingAskChange?.({
          question: inFlight.question,
          action: inFlight.action,
          parentAskId: inFlight.parentAskId,
          answer: state.text,
          settled: false,
          askId: state.askId ?? undefined,
          searching: state.status === "streaming" && state.toolCalls.length > 0,
          decision:
            state.status === "context-incomplete"
              ? { pendingSegments: state.pendingSegments, reason: state.message ?? "" }
              : undefined,
        });
        return;
      case "done":
        onPendingAskChange?.({
          question: inFlight.question,
          action: inFlight.action,
          parentAskId: inFlight.parentAskId,
          answer: state.text,
          settled: true,
          askId: state.askId ?? undefined,
          searching: false,
        });
        return;
      default:
        // Ended early after text was already shown (ADR-0032): the text stays
        // on screen as a settled row until main's interrupted row replaces it
        // by `askId` — or, when the save itself failed, for good, marked as
        // not saved. Like `done`, `inFlight` is kept so the row stays
        // reported; the next ask replaces it. The question was answered in
        // part, so it does not return to the input.
        if (state.text.length > 0 && inFlight.action !== "explain") {
          onPendingAskChange?.({
            question: inFlight.question,
            action: inFlight.action,
            parentAskId: inFlight.parentAskId,
            answer: state.text,
            settled: true,
            askId: state.askId ?? undefined,
            searching: false,
            ...(state.status === "error" && state.message === ASK_SAVE_FAILED_MESSAGE
              ? { unsaved: true }
              : {}),
          });
          return;
        }
        // Refused, cancelled or failed: nothing was, or will be, written by
        // *this* row's own composer copy — main writes a durable outcome row
        // instead (`ask.ipc.ts`'s `runAndBroadcast`), which `Panel` picks up
        // through the ordinary broadcast once it lands. The provisional row
        // must go regardless, and the next ask must start from a clean
        // slate. The question text (and, for now, only the text — decision 2's
        // image half arrives in PR 2) returns to the input so the person can
        // edit or resend without retyping it. An explain that actually
        // failed (`error`/`refused`, not a deliberate `cancelled`) is
        // reported once here, while `inFlight.parentAskId` still identifies
        // which row it was about — the composer clears `inFlight` in the
        // very next lines, so this is the last moment that link exists.
        setQuestion(inFlight.question ?? "");
        if (
          inFlight.action === "explain" &&
          inFlight.parentAskId &&
          (state.status === "error" || state.status === "refused")
        ) {
          onExplanationFailed?.(inFlight.parentAskId, state.message, state.code);
        }
        setInFlight(null);
        onPendingAskChange?.(null);
    }
  }, [
    inFlight,
    onExplanationFailed,
    onPendingAskChange,
    state.status,
    state.text,
    state.askId,
    state.toolCalls,
    state.pendingSegments,
    state.message,
    state.code,
  ]);

  return (
    <section className={styles.panel}>
      <div className={styles.actions} role="group" aria-label={t("ask.actionsLabel")}>
        <Button
          type="button"
          variant="ghost"
          disabled={isDisabled || isAsking}
          onClick={assistMe}
          aria-description={assistTitle}
        >
          <Sparkles size={14} aria-hidden="true" />
          {assistLabel}
        </Button>
        <Button
          type="button"
          variant="ghost"
          disabled={isDisabled || isAsking}
          onClick={analyzeScreen}
          aria-description={t("ask.analyzeScreenTitle")}
        >
          <Camera size={14} aria-hidden="true" />
          {t("ask.analyzeScreen")}
        </Button>
        <Button
          type="button"
          variant="ghost"
          disabled={
            isDisabled ||
            isAsking ||
            recap.state.status === "running" ||
            recap.state.status === "context-incomplete"
          }
          onClick={recap.generate}
        >
          <ListChecks size={14} aria-hidden="true" />
          {t("ask.recap")}
        </Button>
        {/* Which model the next Ask requests first; the answer itself says
            which one replied, fallback included (ADR-0034). */}
        {answerModel && (
          <span
            className={styles.modelChip}
            role="note"
            aria-description={t(
              answerModel.where === "local" ? "ask.modelChipLocalTitle" : "ask.modelChipCloudTitle",
            )}
            data-testid="ask-model-chip"
          >
            <Cpu size={12} aria-hidden="true" />
            {t("ask.modelChip", { model: answerModel.modelId })}
          </span>
        )}
      </div>
      <div className={styles.row}>
        <PenLine className={styles.pen} aria-hidden="true" />
        <input
          value={isAsking ? "" : question}
          onChange={(event) => setQuestion(event.target.value)}
          onKeyDown={(event) => {
            if (event.key !== "Enter") return;
            if (event.metaKey || event.ctrlKey) {
              event.preventDefault();
              // The composer-local twins of the two global shortcuts.
              if (event.shiftKey) analyzeScreen();
              else assistMe();
              return;
            }
            event.preventDefault();
            submit("context");
          }}
          placeholder={placeholder ?? t("ask.questionPlaceholder")}
          disabled={isDisabled || isAsking}
        />
        <Button
          type="button"
          variant="ghost"
          iconOnly
          aria-label={t("panel.saveScreenshot")}
          disabled={isDisabled}
          onClick={saveScreenshot}
        >
          <ImagePlus size={15} aria-hidden="true" />
        </Button>
        {/* Never disabled for being empty: a greyed-out primary read as
            broken. Empty, it is "Assist me" (the same ask ⌘⏎ runs); once
            the person types, it becomes "Ask" about what they wrote. */}
        <Button
          type="button"
          variant="primary"
          disabled={isDisabled || isAsking}
          onClick={primaryAsks ? () => submit("context") : assistMe}
        >
          {primaryAsks ? t("ask.submit") : assistLabel}
        </Button>
      </div>

      <div className={styles.modeSwitch} role="group" aria-label={t("ask.modeLabel")}>
        <Button
          type="button"
          variant="ghost"
          className={styles.modeButton}
          disabled={isDisabled || isAsking || question.trim().length === 0}
          onClick={() => submit("general")}
        >
          <BookOpenText size={13} aria-hidden="true" />
          {t("ask.generalMode")}
        </Button>
        <span className={styles.shortcutHint}>{t("ask.shortcuts")}</span>
      </div>

      {captureFailed && (
        <p className={styles.error} role="alert">
          {t("ask.captureFailed")}
        </p>
      )}

      {/* Every other in-flight/terminal status — streaming, searching,
          the pending-speech decision, refused, error, cancelled — is the
          thread's own pending row now (`onPendingAskChange`, `AskBubble`),
          not a block under this composer: the composer stays quiet so its
          height never moves mid-answer (composer cleanup plan, PR 1). */}

      {recap.state.status === "running" && (
        <p className={[styles.notice, styles.noticeRow].join(" ")}>
          <YuiFace state="thinking" size={20} />
          {t("ask.recapRunning", { chunk: recap.state.chunk, chunks: recap.state.chunks })}
        </p>
      )}
      {recap.state.status === "failed" && recap.state.message && (
        <p className={[styles.error, styles.errorRow].join(" ")}>
          <YuiFace state="failed" size={20} />
          {t("ask.recapFailed", { message: recap.state.message })}
        </p>
      )}
      {recap.state.status === "refused" && recap.state.code && (
        <div className={styles.refusedNotice} data-testid="recap-refused">
          <FreeSessionsRefusalView code={recap.state.code} />
        </div>
      )}
      {recap.state.status === "done" && <p className={styles.notice}>{t("ask.recapDone")}</p>}
      {recap.state.status === "cancelled" && <p className={styles.notice}>{t("ask.cancelled")}</p>}
      {recap.state.status === "context-incomplete" && (
        <div className={styles.notice} role="alert">
          <p>{recap.state.message}</p>
          {/* No "answer now" here, on purpose: a recap that proceeds past
              unsettled speech loses that speech from both the recap and every
              later bounded transcript (item 2, 2026-09-11 fix wave) — the
              barrier offers wait or cancel only. */}
          <Button type="button" variant="secondary" onClick={() => recap.resolvePending("wait")}>
            {t("ask.keepWaiting")}
          </Button>
          <Button type="button" variant="secondary" onClick={() => recap.resolvePending("cancel")}>
            {t("ask.cancel")}
          </Button>
        </div>
      )}
    </section>
  );
}

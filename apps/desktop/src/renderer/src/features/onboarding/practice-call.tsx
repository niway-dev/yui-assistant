import { useEffect, useRef, useState } from "react";
import { ArrowLeft, ArrowRight, CircleCheck, Play } from "lucide-react";
import { useTranslations, type MessageKey } from "@invisible-assistant/i18n";
import type { AccountSnapshot } from "@shared/types";
import { Button } from "@renderer/ui/button";
import { YuiFace } from "@renderer/ui/yui-face";
import styles from "./practice-call.module.css";

/** The practice call's script, in ms after Play: the question is "heard", then the answer is "thought about". */
export const PRACTICE_TIMING = { heardAt: 1800, thinkingAt: 2400, answeredAt: 4200 } as const;

type Phase = "idle" | "playing" | "heard" | "thinking" | "done";

const STATUS: Record<Phase, { title: MessageKey; note: MessageKey }> = {
  idle: { title: "onboarding.practiceIdleTitle", note: "onboarding.practiceIdleNote" },
  playing: { title: "onboarding.practicePlayingTitle", note: "onboarding.practicePlayingNote" },
  heard: { title: "onboarding.practiceHeardTitle", note: "onboarding.practiceHeardNote" },
  thinking: { title: "onboarding.practiceThinkingTitle", note: "onboarding.practiceThinkingNote" },
  done: { title: "onboarding.practiceDoneTitle", note: "onboarding.practiceDoneNote" },
};

export interface PracticeCallProps {
  /** Where the answer says it ran: the Cloud trial, this Mac or the own-key provider's name. */
  where: string;
  /** Cloud was chosen: only then does the practice question count against the free trial. */
  cloud: boolean;
  account: AccountSnapshot | null;
  /** Back to the setup stages. */
  onBack: () => void;
  /** "Skip, go to Home" and "Go to Home": both finish setup through the wizard's completion path. */
  onFinish: () => void;
  finishing: boolean;
  error: string | null;
}

/**
 * The practice call (design "Onboarding v2", screen P). Entirely scripted: no
 * audio plays, nothing is captured or transcribed, and the question, the
 * "heard" line and the answer are fixed text on a timer. Its one real side
 * effect is the trial counter: when Cloud is chosen, the person is signed in
 * and the account is the simulated one, the first answer calls
 * `account.demo("use-one-question")` once, so the counter in the Cloud card
 * moves like it will on the real server.
 */
export function PracticeCall({
  where,
  cloud,
  account,
  onBack,
  onFinish,
  finishing,
  error,
}: PracticeCallProps) {
  const t = useTranslations();
  const [phase, setPhase] = useState<Phase>("idle");
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  const counted = useRef(false);

  useEffect(
    () => () => {
      for (const timer of timers.current) clearTimeout(timer);
    },
    [],
  );

  const signedIn = account?.state.status === "signed-in";
  const countsAgainstTrial = cloud && signedIn && account?.simulated === true;
  useEffect(() => {
    if (phase !== "done" || !countsAgainstTrial || counted.current) return;
    counted.current = true;
    void window.api.account.demo("use-one-question").catch(() => {});
  }, [phase, countsAgainstTrial]);

  const play = (): void => {
    if (phase !== "idle") return;
    setPhase("playing");
    timers.current = [
      setTimeout(() => setPhase("heard"), PRACTICE_TIMING.heardAt),
      setTimeout(() => setPhase("thinking"), PRACTICE_TIMING.thinkingAt),
      setTimeout(() => setPhase("done"), PRACTICE_TIMING.answeredAt),
    ];
  };

  const heard = phase === "heard" || phase === "thinking" || phase === "done";
  const left =
    account?.state.status === "signed-in" ? account.state.entitlements.cloud.questionsLeft : null;
  const included =
    account?.state.status === "signed-in"
      ? account.state.entitlements.cloud.questionsIncluded
      : null;

  return (
    <main
      className={styles.screen}
      aria-label={t("onboarding.practiceTitle")}
      data-testid="setup-practice"
    >
      <div className={styles.topBar}>
        <Button type="button" variant="ghost" disabled={finishing} onClick={onBack}>
          <ArrowLeft size={14} aria-hidden="true" />
          {t("onboarding.practiceBack")}
        </Button>
      </div>
      <div className={styles.center}>
        <span className={styles.mascot}>
          <YuiFace
            size={34}
            state={phase === "thinking" ? "thinking" : phase === "done" ? "ready" : "idle"}
          />
        </span>
        <div>
          <h2 className={styles.title}>{t("onboarding.practiceTitle")}</h2>
          <p className={styles.lead}>{t("onboarding.practiceLead")}</p>
          <span className={styles.simulated}>{t("onboarding.practiceSimulated")}</span>
        </div>

        <div className={styles.stage}>
          <span className={styles.dot} data-phase={phase} aria-hidden="true" />
          <div className={styles.grow}>
            <div className={styles.stageTitle} role="status">
              {t(STATUS[phase].title)}
            </div>
            <div className={styles.note}>
              {t(
                phase === "done" && countsAgainstTrial
                  ? "onboarding.practiceDoneCounted"
                  : STATUS[phase].note,
              )}
            </div>
          </div>
          {phase === "idle" && (
            <Button type="button" variant="primary" onClick={play}>
              <Play size={14} aria-hidden="true" />
              {t("onboarding.practicePlay")}
            </Button>
          )}
          {phase === "playing" && (
            <span className={styles.listening}>{t("onboarding.practiceListening")}</span>
          )}
        </div>

        {heard && (
          <div className={styles.heard}>
            <span className={styles.kicker}>{t("onboarding.practiceHeard")}</span>
            <blockquote className={styles.quote}>{t("onboarding.practiceQuestion")}</blockquote>
          </div>
        )}

        <p className={styles.note}>{t("onboarding.practiceNoAudio")}</p>
        <Button type="button" variant="ghost" disabled={finishing} onClick={onFinish}>
          {t("onboarding.practiceSkip")}
        </Button>
        {error && (
          <p className={styles.error} role="alert">
            {error}
          </p>
        )}
      </div>

      {(phase === "thinking" || phase === "done") && (
        <aside className={styles.overlay} aria-label={t("onboarding.practiceOverlayLabel")}>
          <div className={styles.overlayHead}>
            <span className={styles.live} aria-hidden="true" />
            {t("onboarding.practiceOverlayTitle")}
            <span className={styles.grow} />
            <span className={styles.where}>{where}</span>
          </div>
          {phase === "thinking" && (
            <p className={styles.overlayMuted}>{t("onboarding.practiceThinking")}</p>
          )}
          {phase === "done" && (
            <>
              <p className={styles.answer} data-testid="setup-practice-answer">
                {t("onboarding.practiceAnswer")}
              </p>
              {countsAgainstTrial && left !== null && included !== null && (
                <p className={styles.overlayMuted}>
                  {t("onboarding.practiceQuestionsLeft", { left, included })}
                </p>
              )}
            </>
          )}
        </aside>
      )}

      {phase === "done" && (
        <div className={styles.doneBar}>
          <CircleCheck size={16} className={styles.doneIcon} aria-hidden="true" />
          <span className={styles.grow}>{t("onboarding.practiceDone")}</span>
          <Button type="button" variant="primary" disabled={finishing} onClick={onFinish}>
            {t("onboarding.practiceGoHome")}
            <ArrowRight size={14} aria-hidden="true" />
          </Button>
        </div>
      )}
    </main>
  );
}

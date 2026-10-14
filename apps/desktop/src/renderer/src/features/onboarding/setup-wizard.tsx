import { useState, type ReactNode } from "react";
import { Check, MessageCircleQuestion, ShieldCheck, Lock, type LucideIcon } from "lucide-react";
import type { MessageKey } from "@invisible-assistant/i18n";
import { useTranslations } from "@invisible-assistant/i18n";
import type { AudioMode, ReasoningMode } from "@shared/types";
import { useSettings, type SetupDefaults } from "@renderer/app/settings-store";
import { useTranscriptionEngines } from "@renderer/features/models/use-transcription-engines";
import { Button } from "@renderer/ui/button";
import { YuiFace } from "@renderer/ui/yui-face";
import { AnswersStep, type CloudMode } from "./answers-step";
import { AudioStep } from "./audio-step";
import { DoneStep } from "./done-step";
import { PermissionsStep } from "./permissions-step";
import { ProfileStep } from "./profile-step";
import { LOCAL_TRANSCRIPTION, TranscriptBadge, TranscriptStep } from "./transcript-step";
import { requiredPermissionsGranted, usePermissionStatuses } from "./use-permission-statuses";
import styles from "./setup-wizard.module.css";

/**
 * The steps, in order (NIW2-81; Claude Design "Turn 3 · First run"). There is
 * no Privacy step on purpose: capture protection is always on (it is the
 * product's point) and audio is never stored, so there is nothing to choose.
 */
export const SETUP_STEPS = [
  "welcome",
  "permissions",
  "audio",
  "transcript",
  "answers",
  "profile",
  "done",
] as const;
export type SetupStep = (typeof SETUP_STEPS)[number];

const STEP_LABEL: Record<SetupStep, MessageKey> = {
  welcome: "onboarding.stepWelcome",
  permissions: "onboarding.stepPermissions",
  audio: "onboarding.stepAudio",
  transcript: "onboarding.stepTranscript",
  answers: "onboarding.stepAnswers",
  profile: "onboarding.stepProfile",
  done: "onboarding.stepDone",
};

const STEP_TITLE: Partial<Record<SetupStep, MessageKey>> = {
  permissions: "onboarding.permissionsTitle",
  audio: "onboarding.audioTitle",
  transcript: "onboarding.transcriptTitle",
  answers: "onboarding.answersTitle",
  profile: "onboarding.profileTitle",
};

const STEP_DESCRIPTION: Partial<Record<SetupStep, MessageKey>> = {
  permissions: "onboarding.permissionsDescription",
  audio: "onboarding.audioDescription",
  transcript: "onboarding.transcriptDescription",
  answers: "onboarding.answersDescription",
  profile: "onboarding.profileDescription",
};

const WELCOME_POINTS: readonly {
  icon: LucideIcon;
  tone: "call" | "live" | "brand";
  title: MessageKey;
  body: MessageKey;
}[] = [
  {
    icon: ShieldCheck,
    tone: "call",
    title: "onboarding.pointHiddenTitle",
    body: "onboarding.pointHiddenBody",
  },
  {
    icon: Lock,
    tone: "live",
    title: "onboarding.pointLocalTitle",
    body: "onboarding.pointLocalBody",
  },
  {
    icon: MessageCircleQuestion,
    tone: "brand",
    title: "onboarding.pointAskTitle",
    body: "onboarding.pointAskBody",
  },
];

/** What the wizard collects. Nothing here is written until the last step. */
export interface SetupDraft extends SetupDefaults {
  profileName: string;
  profileNotes: string;
}

export interface SetupWizardProps {
  /**
   * `"first-run"`: opened by itself on a fresh install — the escape hatch is
   * "Set up later", which stops it reopening by itself but does *not* mark
   * the setup as saved. `"replay"`: opened from Settings — the escape hatch
   * is "Cancel", which writes nothing at all.
   */
  mode: "first-run" | "replay";
  /** Called once the wizard is done with — after a save, a skip, or a cancel. */
  onClose: () => void;
}

/**
 * The guided setup (NIW2-81; guided-setup spec,
 * `docs/specs/2026-09-04-guided-transcription-setup-roadmap.md`).
 *
 * Three things stay separate on purpose, because the spec's acceptance
 * criteria require it:
 *
 * - **Preferences** are a local draft until "Go to Home", which writes them in
 *   one `settings:update` (`saveSetupDefaults`), then creates the optional
 *   first profile. Cancel or "Set up later" never writes them. Two actions are
 *   the exception because they are explicit buttons of their own: saving an
 *   API key (a credential, stored the moment it is pasted and saved) and
 *   downloading a model.
 * - **Downloading** runs in main, so it keeps going when the person moves on
 *   or closes the wizard — and saving neither starts nor waits for it.
 * - **Readiness** is never inferred from a saved preference: the Done step
 *   reads it live from `transcription.engines()`, `llmModels.available()` and
 *   the credentials API.
 *
 * Everything saved here is a *default for new calls*. Home's per-call
 * choices ("this meeting only") are untouched.
 */
export function SetupWizard({ mode, onClose }: SetupWizardProps) {
  const t = useTranslations();
  const { settings, saveSetupDefaults, setHasCompletedOnboarding } = useSettings();
  const rerun = mode === "replay";
  const [stepIndex, setStepIndex] = useState(0);
  const [draft, setDraft] = useState<SetupDraft>(() => ({
    audioMode: settings.audioMode,
    transcriptionMode: LOCAL_TRANSCRIPTION.mode,
    reasoningMode: settings.reasoningMode,
    localReasoningModelId: settings.localReasoningModelId,
    microphoneDeviceId: settings.microphoneDeviceId,
    profileName: "",
    profileNotes: "",
  }));
  // The provider the Cloud card selects; kept apart from `reasoningMode`
  // so flipping to This Mac and back does not forget the choice.
  const [cloudMode, setCloudMode] = useState<CloudMode>(
    settings.reasoningMode === "local-llama" ? "anthropic" : settings.reasoningMode,
  );
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const permissions = usePermissionStatuses();
  const engines = useTranscriptionEngines();
  const step = SETUP_STEPS[stepIndex] ?? "welcome";
  const isDone = step === "done";

  const patch = (changes: Partial<SetupDraft>): void =>
    setDraft((prev) => ({ ...prev, ...changes }));
  const goTo = (index: number): void => setStepIndex(index);
  const next = (): void => setStepIndex((index) => Math.min(index + 1, SETUP_STEPS.length - 1));
  const blocked = step === "permissions" && !requiredPermissionsGranted(permissions.statuses);

  const dismiss = (): void => {
    // "Set up later" on a first run only stops the automatic display;
    // `setupVersion` stays where it was, so Settings keeps saying the setup
    // is unfinished.
    if (!rerun && !settings.hasCompletedOnboarding) {
      void setHasCompletedOnboarding(true);
    }
    onClose();
  };

  const save = async (): Promise<void> => {
    setSaving(true);
    setSaveError(null);
    try {
      await saveSetupDefaults(draft);
      const name = draft.profileName.trim();
      if (name) {
        const notes = draft.profileNotes.trim();
        const result = await window.api.profiles.create({
          name,
          ...(notes ? { instructions: notes } : {}),
        });
        // Settings are already saved; keep the wizard open so the profile can
        // be retried, renamed (a taken name is a "collision") or skipped.
        if (!result.ok) {
          setSaveError(t("onboarding.profileError", { message: result.error.message }));
          return;
        }
      }
      onClose();
    } finally {
      setSaving(false);
    }
  };

  const skipProfile = (): void => {
    patch({ profileName: "", profileNotes: "" });
    next();
  };

  let title: ReactNode = step === "welcome" || isDone ? null : t(STEP_TITLE[step]!);
  let description: string | null = STEP_DESCRIPTION[step] ? t(STEP_DESCRIPTION[step]!) : null;
  let body: ReactNode = null;
  switch (step) {
    case "welcome":
      body = (
        <>
          <div className={styles.mascotTile}>
            <YuiFace size={46} state="ready" tone="pink" />
          </div>
          <h2 className={styles.heroTitle}>
            {t(rerun ? "onboarding.welcomeTitleRerun" : "onboarding.welcomeTitle")}
          </h2>
          <p className={styles.heroBody}>
            {t(rerun ? "onboarding.welcomeDescriptionRerun" : "onboarding.welcomeDescription")}
          </p>
          <ul className={styles.points}>
            {WELCOME_POINTS.map(({ icon: Icon, tone, title: pointTitle, body: pointBody }) => (
              <li key={pointTitle} className={styles.point}>
                <span className={styles.pointIcon} data-tone={tone}>
                  <Icon size={16} aria-hidden="true" />
                </span>
                <div>
                  <div className={styles.itemTitle}>{t(pointTitle)}</div>
                  <p className={styles.itemNote}>{t(pointBody)}</p>
                </div>
              </li>
            ))}
          </ul>
        </>
      );
      break;
    case "permissions":
      body = <PermissionsStep permissions={permissions} />;
      break;
    case "audio":
      body = (
        <AudioStep
          audioMode={draft.audioMode}
          microphoneDeviceId={draft.microphoneDeviceId}
          onAudioMode={(audioMode: AudioMode) => patch({ audioMode })}
          onMicrophone={(microphoneDeviceId) => patch({ microphoneDeviceId })}
        />
      );
      break;
    case "transcript":
      title = (
        <span className={styles.titleWithBadge}>
          {t("onboarding.transcriptTitle")}
          <TranscriptBadge />
        </span>
      );
      body = <TranscriptStep engines={engines} />;
      break;
    case "answers":
      body = (
        <AnswersStep
          reasoningMode={draft.reasoningMode}
          cloudMode={cloudMode}
          localModelId={draft.localReasoningModelId}
          onWhere={(where) =>
            patch({
              reasoningMode: where === "local" ? "local-llama" : (cloudMode as ReasoningMode),
            })
          }
          onCloudMode={(mode) => {
            setCloudMode(mode);
            patch({ reasoningMode: mode });
          }}
          onLocalModel={(localReasoningModelId) => patch({ localReasoningModelId })}
        />
      );
      break;
    case "profile":
      body = (
        <ProfileStep
          name={draft.profileName}
          notes={draft.profileNotes}
          onName={(profileName) => patch({ profileName })}
          onNotes={(profileNotes) => patch({ profileNotes })}
        />
      );
      break;
    case "done":
      title = (
        <span className={styles.doneTitle}>
          <YuiFace size={44} state="ready" />
          {t("onboarding.doneTitle")}
        </span>
      );
      description = t("onboarding.doneDescription");
      body = (
        <>
          <DoneStep
            draft={draft}
            permissions={permissions.statuses}
            model={engines.modelFor(draft.transcriptionMode)}
            onEdit={(target) => goTo(SETUP_STEPS.indexOf(target))}
          />
          {saveError && (
            <p className={styles.warn} role="alert">
              {saveError}
            </p>
          )}
        </>
      );
      break;
  }

  const primaryLabel =
    step === "welcome"
      ? t(rerun ? "onboarding.start" : "onboarding.getStarted")
      : step === "profile"
        ? t("onboarding.saveProfile")
        : isDone
          ? t("onboarding.goHome")
          : t("onboarding.continue");
  const primaryDisabled =
    blocked || saving || (step === "profile" && draft.profileName.trim().length === 0);
  const canSkip = step === "profile" || (rerun && stepIndex > 0 && !isDone);

  return (
    <div
      className={styles.overlay}
      role="dialog"
      aria-modal="true"
      aria-label={t("onboarding.title")}
    >
      <section className={styles.dialog}>
        <nav className={styles.rail} aria-label={t("onboarding.stepsLabel")}>
          <div>
            <p className={styles.kicker}>
              {t(rerun ? "onboarding.kickerRerun" : "onboarding.kickerFirst")}
            </p>
            <ol className={styles.steps}>
              {SETUP_STEPS.map((candidate, index) => {
                const state = index < stepIndex ? "past" : index === stepIndex ? "current" : "next";
                const reachable = rerun || index < stepIndex;
                return (
                  <li key={candidate} aria-current={index === stepIndex ? "step" : undefined}>
                    <button
                      type="button"
                      className={styles.stepItem}
                      data-state={state}
                      disabled={!reachable || index === stepIndex}
                      onClick={() => goTo(index)}
                    >
                      <span className={styles.mark} data-state={state}>
                        {state === "past" ? <Check size={12} aria-hidden="true" /> : index + 1}
                      </span>
                      <span className={styles.grow}>{t(STEP_LABEL[candidate])}</span>
                      {candidate === "profile" && (
                        <span className={styles.optional}>{t("onboarding.optional")}</span>
                      )}
                    </button>
                  </li>
                );
              })}
            </ol>
          </div>
          <p className={styles.railNote}>
            {t(rerun ? "onboarding.railRerun" : "onboarding.railFirst")}
          </p>
        </nav>

        <div className={styles.main}>
          <div className={styles.scroll}>
            {(title || description) && (
              <header className={styles.header}>
                {title && <h2 className={styles.title}>{title}</h2>}
                {description && <p className={styles.description}>{description}</p>}
              </header>
            )}
            {body && <div className={styles.body}>{body}</div>}
          </div>

          <footer className={styles.footer}>
            {stepIndex > 0 && (
              <Button type="button" variant="ghost" onClick={() => goTo(stepIndex - 1)}>
                {t("onboarding.back")}
              </Button>
            )}
            {!rerun && !isDone && (
              <Button type="button" variant="ghost" onClick={dismiss}>
                {t("onboarding.setUpLater")}
              </Button>
            )}
            <span className={styles.grow} />
            {canSkip && (
              <Button
                type="button"
                variant="ghost"
                onClick={step === "profile" ? skipProfile : next}
              >
                {t(rerun ? "onboarding.keepAsIs" : "onboarding.skip")}
              </Button>
            )}
            {rerun && (
              <Button type="button" variant="ghost" onClick={dismiss}>
                {t("onboarding.cancel")}
              </Button>
            )}
            <Button
              type="button"
              variant="primary"
              disabled={primaryDisabled}
              onClick={isDone ? () => void save() : next}
            >
              {primaryLabel}
            </Button>
          </footer>
        </div>
      </section>
    </div>
  );
}

import { useEffect, useState, type ReactNode } from "react";
import { ArrowLeft, ArrowRight, Check, Plus } from "lucide-react";
import type { MessageKey } from "@invisible-assistant/i18n";
import { useTranslations } from "@invisible-assistant/i18n";
import { isRunnable, llmCatalogEntry } from "@shared/types";
import { useSettings, type SetupDefaults } from "@renderer/app/settings-store";
import { useTranscriptionEngines } from "@renderer/features/models/use-transcription-engines";
import { Button } from "@renderer/ui/button";
import { YuiFace } from "@renderer/ui/yui-face";
import { AnswersStep, cloudHasKey, type AnswersWhere, type CloudMode } from "./answers-step";
import { ConversationStage, type UseCase } from "./conversation-stage";
import { LOCAL_TRANSCRIPTION, ReadinessStage } from "./readiness-stage";
import { useParakeetAutoDownload } from "./use-parakeet-auto-download";
import { formatModelSize } from "@renderer/features/settings/model-size";
import { useSetupHandoff } from "./setup-handoff";
import { requiredPermissionsGranted, usePermissionStatuses } from "./use-permission-statuses";
import styles from "./setup-wizard.module.css";

/**
 * The three stages, in order (brief `2026-10-15-meeting-threads-memory-ui-brief.md`
 * §11) and the Claude Design "Yui Onboarding v2" walkthrough. Three
 * conceptual stages, not three clicks: macOS dialogs and key entry add their
 * own steps. There is no "managed AI" option, no sample workspace and no
 * thread entity on purpose — none of them exists yet (§11.4, §11.9).
 */
export const SETUP_STAGES = ["access", "ready", "conversation"] as const;
export type SetupStage = (typeof SETUP_STAGES)[number];

const STAGE_LABEL: Record<SetupStage, MessageKey> = {
  access: "onboarding.stageAccess",
  ready: "onboarding.stageReady",
  conversation: "onboarding.stageConversation",
};

const STAGE_HINT: Record<SetupStage, MessageKey> = {
  access: "onboarding.stageAccessHint",
  ready: "onboarding.stageReadyHint",
  conversation: "onboarding.stageConversationHint",
};

const STAGE_TITLE: Record<SetupStage, MessageKey> = {
  access: "onboarding.accessTitle",
  ready: "onboarding.readyTitle",
  conversation: "onboarding.conversationTitle",
};

const STAGE_DESCRIPTION: Record<SetupStage, MessageKey> = {
  access: "onboarding.accessDescription",
  ready: "onboarding.readyDescription",
  conversation: "onboarding.conversationDescription",
};

/** What the wizard collects. Nothing here is written until a final action. */
export interface SetupDraft extends SetupDefaults {
  profileName: string;
  profileInstructions: string;
  useCase: UseCase | null;
}

type FinishOutcome = "skip" | "quick" | "profile";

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

function whereOf(mode: SetupDefaults["reasoningMode"]): AnswersWhere {
  return mode === "local-llama" ? "local" : "cloud";
}

/** A local model counts as chosen when it is one this build can run; the download can come later. */
function localModelChosen(modelId: string): boolean {
  const entry = llmCatalogEntry(modelId);
  return entry !== null && isRunnable(entry);
}

/**
 * The guided setup (NIW2-81; guided-setup spec,
 * `docs/specs/2026-09-04-guided-transcription-setup-roadmap.md`), in the
 * three stages of the 2026-10-15 brief: Access, Get ready, First
 * conversation.
 *
 * Three things stay separate on purpose, because the spec's acceptance
 * criteria require it:
 *
 * - **Preferences** are a local draft until one of the three final actions
 *   (Skip for now, Start with a quick call, Create profile), each of which
 *   writes them in one `settings:update` (`saveSetupDefaults`, ADR-0018);
 *   Create profile then creates the first profile. Cancel or "Set up later"
 *   never writes them. Two actions are the exception because they are
 *   explicit buttons of their own: saving an API key (a credential, stored
 *   the moment it is pasted and saved) and downloading a model.
 * - **Downloading** runs in main, so it keeps going when the person moves on
 *   or closes the wizard — and saving neither starts nor waits for it.
 * - **Readiness** is never inferred from a saved preference: stage 1's gate
 *   and stage 2's list read it live from `transcription.engines()`, the
 *   language-model list and the credentials API.
 *
 * Everything saved here is a *default for new calls*. Home's per-call
 * choices ("this meeting only") are untouched.
 */
export function SetupWizard({ mode, onClose }: SetupWizardProps) {
  const t = useTranslations();
  const { settings, saveSetupDefaults, setHasCompletedOnboarding } = useSettings();
  const setHandoff = useSetupHandoff((state) => state.set);
  const rerun = mode === "replay";
  const [stageIndex, setStageIndex] = useState(0);
  const [maxReached, setMaxReached] = useState(0);
  const [draft, setDraft] = useState<SetupDraft>(() => ({
    audioMode: settings.audioMode,
    transcriptionMode: LOCAL_TRANSCRIPTION.mode,
    reasoningMode: settings.reasoningMode,
    localReasoningModelId: settings.localReasoningModelId,
    microphoneDeviceId: settings.microphoneDeviceId,
    profileName: "",
    profileInstructions: "",
    useCase: null,
  }));
  // A first run starts with no access chosen ("Choose one to continue");
  // a replay starts from what is saved.
  const [where, setWhere] = useState<AnswersWhere | null>(
    rerun ? whereOf(settings.reasoningMode) : null,
  );
  // The provider the Cloud card selects; kept apart from `reasoningMode`
  // so flipping to This Mac and back does not forget the choice.
  const savedCloudMode: CloudMode =
    settings.reasoningMode === "local-llama" ? "anthropic" : settings.reasoningMode;
  const [cloudMode, setCloudMode] = useState<CloudMode>(savedCloudMode);
  const [cloudKeySaved, setCloudKeySaved] = useState<boolean | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const permissions = usePermissionStatuses();
  const engines = useTranscriptionEngines();
  const stage = SETUP_STAGES[stageIndex] ?? "access";
  useParakeetAutoDownload(engines);

  // Setup has its own window size; the previous bounds come back on close.
  useEffect(() => {
    void window.api.mainWindow.setMode("setup");
    return () => {
      void window.api.mainWindow.setMode("app");
    };
  }, []);

  const transcriptModel = engines.modelFor(LOCAL_TRANSCRIPTION.mode);
  const transcriptLine: string | null =
    transcriptModel === null
      ? null
      : transcriptModel.onDisk && transcriptModel.engineReady
        ? t("onboarding.railTranscriptReady")
        : transcriptModel.progress || engines.pending
          ? t("onboarding.railTranscriptDownloading", {
              received: formatModelSize(transcriptModel.progress?.receivedBytes ?? 0),
              total: formatModelSize(transcriptModel.progress?.totalBytes ?? transcriptModel.bytes),
            })
          : engines.error
            ? t("onboarding.railTranscriptFailed")
            : null;

  // The selected provider's key, read when Cloud is chosen or the provider
  // changes, and forgotten when the choice leaves Cloud. Saves and removals in
  // the key row arrive through its `onKeyChange`, so moving between stages
  // does not re-read it.
  useEffect(() => {
    setCloudKeySaved(null);
    if (where !== "cloud") return;
    let cancelled = false;
    void cloudHasKey(cloudMode).then((value) => {
      if (!cancelled) setCloudKeySaved(value);
    });
    return () => {
      cancelled = true;
    };
  }, [where, cloudMode]);

  const answersConnected =
    where === "cloud"
      ? cloudKeySaved === true
      : where === "local"
        ? localModelChosen(draft.localReasoningModelId)
        : false;
  const transcription = engines.modelFor(LOCAL_TRANSCRIPTION.mode);
  const allReady =
    requiredPermissionsGranted(permissions.statuses) &&
    transcription !== null &&
    transcription.onDisk &&
    transcription.engineReady;
  const stageDone: Record<SetupStage, boolean> = {
    access: answersConnected,
    ready: allReady,
    conversation: false,
  };

  const patch = (changes: Partial<SetupDraft>): void =>
    setDraft((prev) => ({ ...prev, ...changes }));
  const goTo = (index: number): void => {
    setStageIndex(index);
    setMaxReached((reached) => Math.max(reached, index));
  };
  const next = (): void => goTo(Math.min(stageIndex + 1, SETUP_STAGES.length - 1));

  /** Replay only: drop this stage's draft changes and move on. */
  const keepAsIs = (): void => {
    if (stage === "access") {
      setWhere(whereOf(settings.reasoningMode));
      setCloudMode(savedCloudMode);
      patch({
        reasoningMode: settings.reasoningMode,
        localReasoningModelId: settings.localReasoningModelId,
      });
    } else if (stage === "ready") {
      patch({ audioMode: settings.audioMode, microphoneDeviceId: settings.microphoneDeviceId });
    }
    next();
  };

  const dismiss = (): void => {
    // "Set up later" on a first run only stops the automatic display;
    // `setupVersion` stays where it was, so Settings keeps saying the setup
    // is unfinished.
    if (!rerun && !settings.hasCompletedOnboarding) {
      void setHasCompletedOnboarding(true);
    }
    onClose();
  };

  const finish = async (outcome: FinishOutcome): Promise<void> => {
    setSaving(true);
    setSaveError(null);
    try {
      await saveSetupDefaults(draft);
      if (outcome === "profile") {
        const name = draft.profileName.trim();
        const instructions = draft.profileInstructions.trim();
        const result = await window.api.profiles.create({
          name,
          ...(instructions ? { instructions } : {}),
        });
        // Settings are already saved; keep the wizard open so the profile can
        // be retried, renamed (a taken name is a "collision") or skipped.
        if (!result.ok) {
          setSaveError(t("onboarding.profileError", { message: result.error.message }));
          return;
        }
        setHandoff({ kind: "profile", slug: result.value.slug });
      } else if (outcome === "quick") {
        setHandoff({ kind: "quick" });
      }
      onClose();
    } catch (caught) {
      // A failed save or profile call keeps the wizard open with the reason,
      // so the person can retry or skip instead of facing a silent dead end.
      setSaveError(
        t("onboarding.saveError", {
          message: caught instanceof Error ? caught.message : String(caught),
        }),
      );
    } finally {
      setSaving(false);
    }
  };

  // What would stop a first call, in the order the prototype checks it. Home
  // gates Start on the real thing; this only says so before the person leaves.
  const blocker: { reason: MessageKey; fix: MessageKey; stage: number } | null =
    transcription === null || !transcription.onDisk || !transcription.engineReady
      ? { reason: "onboarding.blockTranscription", fix: "onboarding.blockFixReady", stage: 1 }
      : permissions.statuses.microphone !== "granted"
        ? { reason: "onboarding.blockMicrophone", fix: "onboarding.blockFixReady", stage: 1 }
        : permissions.statuses.screen !== "granted"
          ? { reason: "onboarding.blockCallAudio", fix: "onboarding.blockFixReady", stage: 1 }
          : !answersConnected
            ? { reason: "onboarding.blockAnswers", fix: "onboarding.blockFixAccess", stage: 0 }
            : null;

  let body: ReactNode = null;
  let footerNote: string | null = null;
  switch (stage) {
    case "access":
      body = (
        <AnswersStep
          where={where}
          cloudMode={cloudMode}
          localModelId={draft.localReasoningModelId}
          onWhere={(choice) => {
            setWhere(choice);
            patch({ reasoningMode: choice === "local" ? "local-llama" : cloudMode });
          }}
          onCloudMode={(provider) => {
            setCloudMode(provider);
            patch({ reasoningMode: provider });
          }}
          onLocalModel={(localReasoningModelId) => patch({ localReasoningModelId })}
          onKeyChange={setCloudKeySaved}
        />
      );
      footerNote = t(
        where === null
          ? "onboarding.accessNoteChoose"
          : answersConnected
            ? "onboarding.accessNoteConnected"
            : "onboarding.accessNoteFinish",
      );
      break;
    case "ready":
      body = (
        <ReadinessStage
          permissions={permissions}
          engines={engines}
          audioMode={draft.audioMode}
          microphoneDeviceId={draft.microphoneDeviceId}
          onAudioMode={(audioMode) => patch({ audioMode })}
          onMicrophone={(microphoneDeviceId) => patch({ microphoneDeviceId })}
          where={where}
          cloudMode={cloudMode}
          localModelId={draft.localReasoningModelId}
          cloudKeySaved={cloudKeySaved}
          onChangeAnswers={() => goTo(0)}
        />
      );
      footerNote = t(allReady ? "onboarding.readyNoteAllSet" : "onboarding.readyNotePending");
      break;
    case "conversation":
      body = (
        <>
          <ConversationStage
            useCase={draft.useCase}
            name={draft.profileName}
            instructions={draft.profileInstructions}
            onUseCase={(useCase) => patch({ useCase })}
            onName={(profileName) => patch({ profileName })}
            onInstructions={(profileInstructions) => patch({ profileInstructions })}
          />
          {blocker && (
            <p className={styles.blocked} data-testid="setup-first-call-blocker">
              <span>{t(blocker.reason)}</span>
              <span className={styles.blockedRest}>{t("onboarding.blockRest")}</span>
              <Button type="button" variant="ghost" onClick={() => goTo(blocker.stage)}>
                {t(blocker.fix)}
              </Button>
            </p>
          )}
          {saveError && (
            <p className={styles.warn} role="alert">
              {saveError}
            </p>
          )}
        </>
      );
      break;
  }

  const isLast = stage === "conversation";

  return (
    <main className={styles.overlay} aria-label={t("onboarding.title")} data-testid="setup-wizard">
      <nav className={styles.rail} aria-label={t("onboarding.stagesLabel")}>
        <div>
          <div className={styles.railHead}>
            <span className={styles.mascotTile}>
              <YuiFace size={26} state="idle" />
            </span>
            <div>
              <div className={styles.railHello}>{t("onboarding.railHello")}</div>
              <div className={styles.itemNote}>
                {t(rerun ? "onboarding.railSubRerun" : "onboarding.railSubFirst")}
              </div>
            </div>
          </div>
          <ol className={styles.steps}>
            {SETUP_STAGES.map((candidate, index) => {
              const state = index < stageIndex ? "past" : index === stageIndex ? "current" : "next";
              const checked = state === "past" && stageDone[candidate];
              const reachable = rerun || (index <= maxReached && (index === 0 || answersConnected));
              return (
                <li key={candidate} aria-current={index === stageIndex ? "step" : undefined}>
                  <button
                    type="button"
                    className={styles.stepItem}
                    data-state={state}
                    disabled={!reachable || index === stageIndex}
                    onClick={() => goTo(index)}
                  >
                    <span className={styles.mark} data-state={checked ? "done" : state}>
                      {checked ? <Check size={12} aria-label={t("onboarding.done")} /> : index + 1}
                    </span>
                    <span className={styles.grow}>
                      <span className={styles.stepLabel}>{t(STAGE_LABEL[candidate])}</span>
                      <span className={styles.stepHint}>{t(STAGE_HINT[candidate])}</span>
                    </span>
                  </button>
                </li>
              );
            })}
          </ol>
        </div>
        <div>
          {transcriptLine && (
            <p className={styles.railDownload} role="status" data-testid="setup-rail-transcription">
              {transcriptLine}
            </p>
          )}
          <p className={styles.railNote}>
            {t(rerun ? "onboarding.railRerun" : "onboarding.railFirst")}
          </p>
        </div>
      </nav>

      <div className={styles.main}>
        <div className={styles.scroll}>
          <header className={styles.header}>
            <p className={styles.stageKicker}>
              {t("onboarding.stageOf", {
                current: stageIndex + 1,
                total: SETUP_STAGES.length,
              })}
            </p>
            <h2 className={styles.title}>{t(STAGE_TITLE[stage])}</h2>
            <p className={styles.description}>{t(STAGE_DESCRIPTION[stage])}</p>
          </header>
          <div className={styles.body} data-wide={isLast}>
            {body}
          </div>
        </div>

        <footer className={styles.footer}>
          {stageIndex > 0 && (
            <Button type="button" variant="ghost" onClick={() => goTo(stageIndex - 1)}>
              <ArrowLeft size={14} aria-hidden="true" />
              {t("onboarding.back")}
            </Button>
          )}
          {!rerun && (
            <Button type="button" variant="ghost" onClick={dismiss}>
              {t("onboarding.setUpLater")}
            </Button>
          )}
          <span className={styles.footerNote} role="status">
            {footerNote}
          </span>
          {rerun && !isLast && (
            <Button type="button" variant="ghost" onClick={keepAsIs}>
              {t("onboarding.keepAsIs")}
            </Button>
          )}
          {rerun && (
            <Button type="button" variant="ghost" onClick={dismiss}>
              {t("onboarding.cancel")}
            </Button>
          )}
          {isLast ? (
            <>
              <Button
                type="button"
                variant="ghost"
                disabled={saving}
                onClick={() => void finish("skip")}
              >
                {t("onboarding.skipForNow")}
              </Button>
              <Button
                type="button"
                variant="secondary"
                disabled={saving}
                onClick={() => void finish("quick")}
              >
                {t("onboarding.quickCall")}
              </Button>
              <Button
                type="button"
                variant="primary"
                disabled={saving || draft.profileName.trim().length === 0}
                onClick={() => void finish("profile")}
              >
                <Plus size={14} aria-hidden="true" />
                {t("onboarding.createProfile")}
              </Button>
            </>
          ) : (
            <Button
              type="button"
              variant="primary"
              disabled={stage === "access" && !answersConnected}
              onClick={next}
            >
              {t("onboarding.continue")}
              <ArrowRight size={14} aria-hidden="true" />
            </Button>
          )}
        </footer>
      </div>
    </main>
  );
}

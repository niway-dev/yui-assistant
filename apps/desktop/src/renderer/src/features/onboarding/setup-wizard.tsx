import { useEffect, useRef, useState, type ReactNode } from "react";
import { ArrowLeft, ArrowRight, Check, Headphones, Plus } from "lucide-react";
import type { MessageKey } from "@invisible-assistant/i18n";
import { useTranslations } from "@invisible-assistant/i18n";
import {
  answeringTreeFor,
  isRunnable,
  isSelectionAllowed,
  llmCatalogEntry,
  type AnswerPreferences,
  type AnswerTier,
  type MeetingDto,
} from "@shared/types";
import { withByokVendor, withLocalAnswers, withLocalModel } from "@renderer/app/answers-edit";
import { useCaptureVisibility } from "@renderer/app/capture-visibility-context";
import {
  useSettings,
  type CallAudioPromptAnswer,
  type SetupDefaults,
} from "@renderer/app/settings-store";
import {
  defaultByokVendor,
  isByokVendor,
  KEYED_VENDORS,
  type ByokVendor,
  type KeyedProvider,
} from "@renderer/features/answering/keyed-vendors";
import { vendorNode } from "@renderer/features/answering/tree-lookup";
import { useAnsweringTree } from "@renderer/features/answering/use-answering-tree";
import { useTranscriptionEngines } from "@renderer/features/models/use-transcription-engines";
import { Button } from "@renderer/ui/button";
import { YuiFace } from "@renderer/ui/yui-face";
import { AnswersStep } from "./answers-step";
import { ConversationStage, type UseCase } from "./conversation-stage";
import { PracticeCall } from "./practice-call";
import { SaveAudioStage } from "./save-audio-stage";
import { LOCAL_TRANSCRIPTION, ReadinessStage } from "./readiness-stage";
import { useParakeetAutoDownload } from "./use-parakeet-auto-download";
import { formatModelSize } from "@renderer/features/settings/model-size";
import { Switch } from "@renderer/features/settings/settings-primitives";
import { requiredPermissionsGranted, usePermissionStatuses } from "./use-permission-statuses";
import styles from "./setup-wizard.module.css";

/**
 * The four stages, in order, of the Claude Design "Onboarding v2"
 * walkthrough plus "Save call audio" (App 7 Save Call Audio design), followed
 * by a practice call. Four conceptual stages, not four clicks: macOS dialogs,
 * key entry and plan activation add their own steps.
 */
export const SETUP_STAGES = ["access", "ready", "audio", "conversation"] as const;
export type SetupStage = (typeof SETUP_STAGES)[number];

const STAGE_LABEL: Record<SetupStage, MessageKey> = {
  access: "onboarding.stageAccess",
  ready: "onboarding.stageReady",
  audio: "settings.saveCallAudioTitle",
  conversation: "onboarding.stageConversation",
};

const STAGE_HINT: Record<SetupStage, MessageKey> = {
  access: "onboarding.stageAccessHint",
  ready: "onboarding.stageReadyHint",
  audio: "onboarding.stageAudioHint",
  conversation: "onboarding.stageConversationHint",
};

const STAGE_TITLE: Record<SetupStage, MessageKey> = {
  access: "onboarding.accessTitle",
  ready: "onboarding.readyTitle",
  audio: "settings.consentTitle",
  conversation: "onboarding.conversationTitle",
};

const STAGE_DESCRIPTION: Record<SetupStage, MessageKey> = {
  access: "onboarding.accessDescription",
  ready: "onboarding.readyDescription",
  audio: "settings.consentIntent",
  conversation: "onboarding.conversationDescription",
};

/**
 * What the wizard collects. Nothing here is written until the person finishes
 * (the practice call's "Go to Home"). The thread instruction text has no field
 * to be stored in yet, so it lives here only while setup is open.
 */
export interface SetupDraft extends SetupDefaults {
  threadName: string;
  threadHelp: string;
  useCase: UseCase | null;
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
 * The saved preferences as this build can run them: a stored choice the
 * answering tree refuses (CLOUD/YUI) reads as the effective local one, so a
 * draft never carries it into the save, which main would refuse as a whole.
 */
function runnableAnswers(answers: AnswerPreferences): AnswerPreferences {
  const tree = answeringTreeFor(answers);
  const { recap, ...rest } = answers;
  return {
    ...rest,
    ...tree.effective,
    ...(recap !== undefined && isSelectionAllowed(tree, recap) ? { recap } : {}),
  };
}

/** A local model counts as chosen when it is one this build can run; the download can come later. */
function localModelChosen(modelId: string): boolean {
  const entry = llmCatalogEntry(modelId);
  return entry !== null && isRunnable(entry);
}

/**
 * The guided setup (NIW2-81; guided-setup spec,
 * `docs/specs/2026-09-04-guided-transcription-setup-roadmap.md`): Answers, Get
 * ready, First conversation, then an optional practice call.
 *
 * Things stay separate on purpose, because the spec's acceptance criteria
 * require it:
 *
 * - **Preferences** are a local draft until the person finishes (the practice
 *   screen's "Skip, go to Home" or "Go to Home"), which writes them in one
 *   `settings:update` (`saveSetupDefaults`, ADR-0018). Cancel or "Set up
 *   later" never writes them. Three actions are the exception because they
 *   are explicit buttons of their own: saving an API key (a credential,
 *   stored the moment it is saved), downloading a model, and "Create thread"
 *   (`meetings.create`).
 * - **Downloading** runs in main, so it keeps going when the person moves on
 *   or closes the wizard — and saving neither starts nor waits for it.
 * - **Readiness** is never inferred from a saved preference: stage 1's gate
 *   and stage 2's list read it live from the account snapshot,
 *   `transcription.engines()`, the language-model list and the credentials API.
 * - **Cloud** is drawn disabled ("Coming soon") while the answering tree says
 *   so; it is never a choice the draft can hold.
 *
 * Everything saved here is a *default for new calls*. Home's per-call
 * choices ("this meeting only") are untouched.
 */
export function SetupWizard({ mode, onClose }: SetupWizardProps) {
  const t = useTranslations();
  const { settings, saveSetupDefaults, setHasCompletedOnboarding, answerCallAudioPrompt } =
    useSettings();
  const tree = useAnsweringTree();
  const rerun = mode === "replay";
  const captureVisibility = useCaptureVisibility();
  // The saved choice as this build can run it (see `runnableAnswers`). A first
  // run and a replay both start on it, so merely opening the wizard never
  // overwrites the stored tier.
  const savedAnswers = runnableAnswers(settings.answers);
  const [stageIndex, setStageIndex] = useState(0);
  const [maxReached, setMaxReached] = useState(0);
  const [practice, setPractice] = useState(false);
  const [draft, setDraft] = useState<SetupDraft>(() => ({
    audioMode: settings.audioMode,
    transcriptionMode: LOCAL_TRANSCRIPTION.mode,
    answers: savedAnswers,
    microphoneDeviceId: settings.microphoneDeviceId,
    threadName: "",
    threadHelp: "",
    useCase: null,
  }));
  // Whether each provider has a stored key, read once; absent until its answer
  // arrives. Saves and removals in the key row update it through `onKeyChange`.
  const [hasKey, setHasKey] = useState<Partial<Record<KeyedProvider, boolean>>>({});
  const [thread, setThread] = useState<MeetingDto | null>(null);
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  // "Save call audio": preselected on until the question has been answered;
  // a replay after that starts on the saved choice.
  const [saveAudio, setSaveAudio] = useState(() =>
    settings.callAudioPromptSeen ? settings.saveCallAudio : true,
  );
  const [audioError, setAudioError] = useState<string | null>(null);
  const permissions = usePermissionStatuses();
  const engines = useTranscriptionEngines();
  const stage = SETUP_STAGES[stageIndex] ?? "access";
  useParakeetAutoDownload(engines);

  // A first run starts the Local picker on the model suggested for this Mac's
  // memory (ADR-0060). Read once; a pick made before the list answers wins,
  // and a replay keeps what is saved.
  const localModelPicked = useRef(false);
  useEffect(() => {
    if (rerun) return;
    let cancelled = false;
    void window.api.llmModels.list().then((models) => {
      const suggested = models.find((model) => model.suggested);
      if (cancelled || localModelPicked.current || !suggested) return;
      setDraft((prev) => ({
        ...prev,
        answers: withLocalModel(prev.answers, suggested.entry.id),
      }));
    });
    return () => {
      cancelled = true;
    };
  }, [rerun]);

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

  useEffect(() => {
    for (const vendor of Object.values(KEYED_VENDORS)) {
      void vendor.api
        .hasKey()
        .then((stored) => setHasKey((current) => ({ ...current, [vendor.id]: stored })));
    }
  }, []);

  const vendor: ByokVendor = isByokVendor(draft.answers.vendor) ? draft.answers.vendor : "GEMINI";
  /** The chosen Own key provider's stored key; `null` while it is read or when Own key is not chosen. */
  const ownKeySaved =
    draft.answers.tier === "BYOK" ? (hasKey[KEYED_VENDORS[vendor].id] ?? null) : null;

  const answersConnected =
    draft.answers.tier === "LOCAL"
      ? localModelChosen(draft.answers.localModelId)
      : draft.answers.tier === "BYOK" && ownKeySaved === true;
  const transcription = engines.modelFor(LOCAL_TRANSCRIPTION.mode);
  const allReady =
    requiredPermissionsGranted(permissions.statuses) &&
    transcription !== null &&
    transcription.onDisk &&
    transcription.engineReady;
  const stageDone: Record<SetupStage, boolean> = {
    access: answersConnected,
    ready: allReady,
    audio: settings.callAudioPromptSeen,
    conversation: false,
  };

  const patch = (changes: Partial<SetupDraft>): void =>
    setDraft((prev) => ({ ...prev, ...changes }));
  const goTo = (index: number): void => {
    setStageIndex(index);
    setMaxReached((reached) => Math.max(reached, index));
  };
  const next = (): void => goTo(Math.min(stageIndex + 1, SETUP_STAGES.length - 1));

  const chooseVendor = (next: ByokVendor): void =>
    setDraft((prev) => ({ ...prev, answers: withByokVendor(prev.answers, next) }));

  /** Cloud is never a choice here: its card is drawn disabled. */
  const chooseTier = (tier: AnswerTier): void => {
    if (tier === "LOCAL") {
      setDraft((prev) => ({
        ...prev,
        answers: withLocalAnswers(prev.answers, prev.answers.localModelId),
      }));
    } else if (tier === "BYOK") {
      chooseVendor(defaultByokVendor(draft.answers, hasKey));
    }
  };

  /** Replay only: drop this stage's draft changes and move on. */
  const keepAsIs = (): void => {
    if (stage === "access") {
      patch({ answers: savedAnswers });
    } else if (stage === "ready") {
      patch({ audioMode: settings.audioMode, microphoneDeviceId: settings.microphoneDeviceId });
    }
    next();
  };

  /**
   * The call-audio answer is written the moment it is given, like a saved key:
   * it is consent, not a default the practice call's "Go to Home" reviews.
   * Continue with the switch on is consent; off, or Skip, is not.
   */
  const answerAudio = async (answer: CallAudioPromptAnswer): Promise<void> => {
    setAudioError(null);
    try {
      await answerCallAudioPrompt(answer);
      next();
    } catch (caught) {
      setAudioError(
        t("onboarding.saveError", {
          message: caught instanceof Error ? caught.message : String(caught),
        }),
      );
    }
  };
  const continueAudio = (): void => void answerAudio(saveAudio ? "on" : "off");

  // ⌘⏎ (Ctrl+Enter elsewhere) is Continue on the audio stage, as its button prints.
  const continueAudioRef = useRef(continueAudio);
  continueAudioRef.current = continueAudio;
  useEffect(() => {
    if (stage !== "audio" || practice) return;
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key !== "Enter" || !(event.metaKey || event.ctrlKey)) return;
      event.preventDefault();
      continueAudioRef.current();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [stage, practice]);

  const dismiss = (): void => {
    // "Set up later" on a first run only stops the automatic display;
    // `setupVersion` stays where it was, so Settings keeps saying the setup
    // is unfinished.
    if (!rerun && !settings.hasCompletedOnboarding) {
      void setHasCompletedOnboarding(true);
    }
    onClose();
  };

  /** The one completion path: save the reviewed defaults, then leave for Home. */
  const finish = async (): Promise<void> => {
    setSaving(true);
    setSaveError(null);
    try {
      await saveSetupDefaults(draft);
      onClose();
    } catch (caught) {
      // A failed save keeps the wizard open with the reason, so the person
      // can retry instead of facing a silent dead end.
      setSaveError(
        t("onboarding.saveError", {
          message: caught instanceof Error ? caught.message : String(caught),
        }),
      );
    } finally {
      setSaving(false);
    }
  };

  const createThread = async (): Promise<void> => {
    const name = draft.threadName.trim();
    if (name.length === 0 || creating || thread !== null) return;
    setCreating(true);
    setCreateError(null);
    try {
      setThread(await window.api.meetings.create(name));
    } catch (caught) {
      setCreateError(
        t("onboarding.threadError", {
          message: caught instanceof Error ? caught.message : String(caught),
        }),
      );
    } finally {
      setCreating(false);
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

  if (practice) {
    const chosenTier = tree.tiers.find((tier) => tier.id === draft.answers.tier);
    const chosenVendor = vendorNode(tree, draft.answers.vendor);
    const whereLabel =
      draft.answers.tier === "BYOK" && chosenVendor !== undefined
        ? t(chosenVendor.labelKey as MessageKey)
        : chosenTier !== undefined
          ? t(chosenTier.labelKey as MessageKey)
          : "";
    return (
      <PracticeCall
        where={whereLabel}
        onBack={() => setPractice(false)}
        onFinish={() => void finish()}
        finishing={saving}
        error={saveError}
      />
    );
  }

  let body: ReactNode = null;
  let footerNote: string | null = null;
  switch (stage) {
    case "access":
      body = (
        <AnswersStep
          answers={draft.answers}
          keySaved={ownKeySaved}
          onTier={chooseTier}
          onVendor={chooseVendor}
          onLocalModel={(localModelId) => {
            localModelPicked.current = true;
            setDraft((prev) => ({ ...prev, answers: withLocalModel(prev.answers, localModelId) }));
          }}
          onKeyChange={(stored) =>
            setHasKey((current) => ({ ...current, [KEYED_VENDORS[vendor].id]: stored }))
          }
        />
      );
      footerNote = t(
        answersConnected
          ? "onboarding.accessNoteConnected"
          : draft.answers.tier === "LOCAL"
            ? "onboarding.accessNoteLocal"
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
          answers={draft.answers}
          ownKeySaved={ownKeySaved}
          onChangeAnswers={() => goTo(0)}
        />
      );
      footerNote = t(allReady ? "onboarding.readyNoteAllSet" : "onboarding.readyNotePending");
      break;
    case "audio":
      body = (
        <SaveAudioStage
          retentionDays={settings.callAudioRetentionDays}
          saveAudio={saveAudio}
          onSaveAudio={setSaveAudio}
        />
      );
      footerNote =
        audioError ?? t(saveAudio ? "onboarding.audioNoteOn" : "onboarding.audioNoteOff");
      break;
    case "conversation":
      body = (
        <>
          <ConversationStage
            useCase={draft.useCase}
            name={draft.threadName}
            help={draft.threadHelp}
            created={thread}
            creating={creating}
            createError={createError}
            onUseCase={(useCase) => patch({ useCase })}
            onName={(threadName) => patch({ threadName })}
            onHelp={(threadHelp) => patch({ threadHelp })}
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
          {captureVisibility.canHide && (
            <div className={styles.railShare} data-testid="setup-share-toggle">
              <div className={styles.railShareText}>
                <span className={styles.railShareTitle}>{t("onboarding.shareToggleTitle")}</span>
                <span className={styles.railShareHint}>
                  {t(
                    captureVisibility.captureVisible
                      ? "onboarding.shareToggleHintOn"
                      : "onboarding.shareToggleHintOff",
                  )}
                </span>
              </div>
              <Switch
                checked={captureVisibility.captureVisible}
                label={t("onboarding.shareToggleTitle")}
                onCheckedChange={(next) => void captureVisibility.setCaptureVisible(next)}
              />
            </div>
          )}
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
          <div className={styles.body} data-wide={isLast || stage === "access"}>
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
          {rerun && !isLast && stage !== "audio" && (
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
                onClick={() => {
                  patch({ useCase: null });
                  setPractice(true);
                }}
              >
                {t("onboarding.skipPersonalisation")}
              </Button>
              <Button
                type="button"
                variant="secondary"
                disabled={creating || thread !== null || draft.threadName.trim().length === 0}
                onClick={() => void createThread()}
              >
                <Plus size={14} aria-hidden="true" />
                {t(thread ? "onboarding.threadCreatedButton" : "onboarding.createThread")}
              </Button>
              <Button type="button" variant="primary" onClick={() => setPractice(true)}>
                <Headphones size={14} aria-hidden="true" />
                {t("onboarding.tryPractice")}
              </Button>
            </>
          ) : stage === "audio" ? (
            <>
              <Button type="button" variant="secondary" onClick={() => void answerAudio("skip")}>
                {t("onboarding.audioSkip")}
              </Button>
              <Button
                type="button"
                variant="primary"
                aria-keyshortcuts="Meta+Enter"
                onClick={continueAudio}
              >
                {t("onboarding.continue")}
                <kbd className={styles.keys} aria-hidden="true">
                  ⌘⏎
                </kbd>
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

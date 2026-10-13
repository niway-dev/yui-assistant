import { useEffect, useState, type ReactNode } from "react";
import type { MessageKey } from "@invisible-assistant/i18n";
import { useTranslations } from "@invisible-assistant/i18n";
import {
  TRANSCRIPTION_OPTIONS,
  type AudioMode,
  type PermissionKind,
  type PermissionState,
  type ReasoningMode,
  type TranscriptionModelState,
} from "@shared/types";
import { useSettings, type SetupDefaults } from "@renderer/app/settings-store";
import { ModelDownloadPanel } from "@renderer/features/models/llm-download-panel";
import { useTranscriptionEngines } from "@renderer/features/models/use-transcription-engines";
import { formatModelSize } from "@renderer/features/settings/model-size";
import { Button } from "@renderer/ui/button";
import { YuiFace } from "@renderer/ui/yui-face";
import { PERMISSION_STATUS_LABEL_KEY } from "./permission-status-label";
import styles from "./setup-wizard.module.css";

/**
 * The steps, in order (NIW2-81; PR #89's handoff, "Open" item 1). "First
 * profile (optional)" and the RAM-based local tier recommendation are not
 * built yet — see the PR's open questions.
 */
export const SETUP_STEPS = [
  "welcome",
  "permissions",
  "audio",
  "transcript",
  "answers",
  "done",
] as const;
export type SetupStep = (typeof SETUP_STEPS)[number];

const STEP_LABEL: Record<SetupStep, MessageKey> = {
  welcome: "onboarding.stepWelcome",
  permissions: "onboarding.stepPermissions",
  audio: "onboarding.stepAudio",
  transcript: "onboarding.stepTranscript",
  answers: "onboarding.stepAnswers",
  done: "onboarding.stepDone",
};

const PERMISSION_KINDS: readonly PermissionKind[] = ["microphone", "screen"];
const PERMISSION_TITLE: Record<PermissionKind, MessageKey> = {
  microphone: "onboarding.micTitle",
  screen: "onboarding.screenTitle",
};
const PERMISSION_DESCRIPTION: Record<PermissionKind, MessageKey> = {
  microphone: "onboarding.micDescription",
  screen: "onboarding.screenDescription",
};

/** "Both" first: it is the default and the one most calls need. */
const AUDIO_ORDER: readonly AudioMode[] = ["both", "microphone", "system"];
const AUDIO_LABEL: Record<AudioMode, MessageKey> = {
  both: "settings.audioModeBoth",
  microphone: "settings.audioModeMicrophone",
  system: "settings.audioModeSystem",
};
const AUDIO_HINT: Record<AudioMode, MessageKey> = {
  both: "onboarding.audioBothHint",
  microphone: "onboarding.audioMicrophoneHint",
  system: "onboarding.audioSystemHint",
};

/**
 * Local first: it is the default (ADR-0018). Then every cloud provider the app
 * supports (ADR-0030, ADR-0031), each with its own key and its own note on
 * where a question is sent.
 */
const ANSWER_ORDER: readonly ReasoningMode[] = ["local-llama", "anthropic", "openai", "gemini"];
const ANSWER_COPY: Record<
  ReasoningMode,
  { title: MessageKey; benefit: MessageKey; limit: MessageKey }
> = {
  "local-llama": {
    title: "onboarding.answersLocalTitle",
    benefit: "onboarding.answersLocalBenefit",
    limit: "onboarding.answersLocalLimit",
  },
  anthropic: {
    title: "onboarding.answersAnthropicTitle",
    benefit: "onboarding.answersCloudBenefit",
    limit: "onboarding.answersAnthropicLimit",
  },
  openai: {
    title: "onboarding.answersOpenaiTitle",
    benefit: "onboarding.answersCloudBenefit",
    limit: "onboarding.answersOpenaiLimit",
  },
  gemini: {
    title: "onboarding.answersCloudTitle",
    benefit: "onboarding.answersCloudBenefit",
    limit: "onboarding.answersCloudLimit",
  },
};

/** The provider's name as the Review step's key status shows it. */
const CLOUD_PROVIDER_NAME: Record<Exclude<ReasoningMode, "local-llama">, string> = {
  anthropic: "Anthropic",
  openai: "OpenAI",
  gemini: "Gemini",
};

function cloudHasKey(mode: Exclude<ReasoningMode, "local-llama">): Promise<boolean> {
  switch (mode) {
    case "anthropic":
      return window.api.credentials.anthropicHasKey();
    case "openai":
      return window.api.credentials.openaiHasKey();
    case "gemini":
      return window.api.credentials.geminiHasKey();
  }
}

/**
 * The one transcription choice the Transcript step offers (ADR-0025: one
 * engine, Parakeet). Picked from the catalog rather than hardcoded, so the
 * model name and size the step shows are the same facts Settings shows.
 */
const LOCAL_TRANSCRIPTION = TRANSCRIPTION_OPTIONS[0]!;

export interface SetupWizardProps {
  /**
   * `"first-run"`: opened by itself on a fresh install — the escape hatch is
   * "Skip for now", which stops it reopening by itself but does *not* mark
   * the setup as saved. `"replay"`: opened from Settings — the escape hatch
   * is "Cancel", which writes nothing at all.
   */
  mode: "first-run" | "replay";
  /** Called once the wizard is done with — after a save, a skip, or a cancel. */
  onClose: () => void;
}

/**
 * The guided first-run setup (NIW2-81; guided-setup spec,
 * `docs/specs/2026-09-04-guided-transcription-setup-roadmap.md`).
 *
 * Three things stay separate on purpose, because the spec's acceptance
 * criteria require it:
 *
 * - **Preferences** are a local draft until "Save as my default", which
 *   writes them in one `settings:update` (`saveSetupDefaults`). Cancel or
 *   Skip never writes them.
 * - **Downloading** the transcription model is its own explicit action on the
 *   Transcript step. It runs in main, so it keeps going when the person moves
 *   on or closes the wizard — and saving neither starts nor waits for it.
 * - **Readiness** is never inferred from a saved preference: the review step
 *   reads it live from `transcription.engines()`, `llmModels.available()` and
 *   `credentials.geminiHasKey()`.
 *
 * Everything saved here is a *default for new calls*. Home's per-call
 * choices ("this meeting only") are untouched.
 */
export function SetupWizard({ mode, onClose }: SetupWizardProps) {
  const t = useTranslations();
  const { settings, saveSetupDefaults, setHasCompletedOnboarding } = useSettings();
  const [stepIndex, setStepIndex] = useState(0);
  const [draft, setDraft] = useState<SetupDefaults>(() => ({
    audioMode: settings.audioMode,
    transcriptionMode: LOCAL_TRANSCRIPTION.mode,
    reasoningMode: settings.reasoningMode,
  }));
  const [saving, setSaving] = useState(false);
  const engines = useTranscriptionEngines();
  const step = SETUP_STEPS[stepIndex] ?? "welcome";
  const isLast = stepIndex === SETUP_STEPS.length - 1;

  const dismiss = (): void => {
    // Skip on a first run only stops the automatic display; `setupVersion`
    // stays where it was, so Settings keeps saying the setup is unfinished.
    if (mode === "first-run" && !settings.hasCompletedOnboarding) {
      void setHasCompletedOnboarding(true);
    }
    onClose();
  };

  const save = async (): Promise<void> => {
    setSaving(true);
    try {
      await saveSetupDefaults(draft);
      onClose();
    } finally {
      setSaving(false);
    }
  };

  let title: ReactNode;
  let description: string;
  let body: ReactNode = null;
  switch (step) {
    case "welcome":
      title = (
        <span className={styles.welcomeTitle}>
          <YuiFace size={56} state="ready" />
          <span>{t("onboarding.welcomeTitle")}</span>
        </span>
      );
      description = t("onboarding.welcomeDescription");
      break;
    case "permissions":
      title = t("onboarding.permissionsTitle");
      description = t("onboarding.permissionsDescription");
      body = <PermissionsStep />;
      break;
    case "audio":
      title = t("onboarding.audioTitle");
      description = t("onboarding.audioDescription");
      body = (
        <ChoiceGroup
          name="setup-audio"
          label={t("onboarding.audioTitle")}
          options={AUDIO_ORDER.map((value) => ({
            value,
            title: t(AUDIO_LABEL[value]),
            lines: [t(AUDIO_HINT[value])],
          }))}
          selected={draft.audioMode}
          onSelect={(audioMode) => setDraft((prev) => ({ ...prev, audioMode }))}
        />
      );
      break;
    case "transcript":
      title = t("onboarding.transcriptTitle");
      description = t("onboarding.transcriptDescription");
      body = <TranscriptStep engines={engines} />;
      break;
    case "answers":
      title = t("onboarding.answersTitle");
      description = t("onboarding.answersDescription");
      body = (
        <>
          <ChoiceGroup
            name="setup-answers"
            label={t("onboarding.answersTitle")}
            options={ANSWER_ORDER.map((value) => ({
              value,
              title: t(ANSWER_COPY[value].title),
              lines: [t(ANSWER_COPY[value].benefit), t(ANSWER_COPY[value].limit)],
            }))}
            selected={draft.reasoningMode}
            onSelect={(reasoningMode) => setDraft((prev) => ({ ...prev, reasoningMode }))}
          />
          <p className={styles.note}>{t("onboarding.answersConfidential")}</p>
        </>
      );
      break;
    case "done":
      title = t("onboarding.doneTitle");
      description = t("onboarding.doneDescription");
      body = <ReviewStep draft={draft} model={engines.modelFor(draft.transcriptionMode)} />;
      break;
  }

  return (
    <div
      className={styles.overlay}
      role="dialog"
      aria-modal="true"
      aria-label={t("onboarding.title")}
    >
      <section className={styles.dialog}>
        <nav className={styles.steps} aria-label={t("onboarding.stepsLabel")}>
          <ol>
            {SETUP_STEPS.map((candidate, index) => (
              <li
                key={candidate}
                className={styles.stepItem}
                data-state={index < stepIndex ? "past" : index === stepIndex ? "current" : "next"}
                aria-current={index === stepIndex ? "step" : undefined}
              >
                {t(STEP_LABEL[candidate])}
              </li>
            ))}
          </ol>
          <p className={styles.stepsFooter}>{t("onboarding.footerNote")}</p>
        </nav>

        <div className={styles.content}>
          <header>
            <h2 className={styles.title}>{title}</h2>
            <p className={styles.description}>{description}</p>
          </header>
          {body && <div className={styles.body}>{body}</div>}

          <footer className={styles.footer}>
            <Button type="button" variant="ghost" onClick={dismiss}>
              {mode === "replay" ? t("onboarding.cancel") : t("onboarding.skip")}
            </Button>
            <div className={styles.actions}>
              {stepIndex > 0 && (
                <Button type="button" variant="ghost" onClick={() => setStepIndex(stepIndex - 1)}>
                  {t("onboarding.back")}
                </Button>
              )}
              {isLast ? (
                <Button
                  type="button"
                  variant="primary"
                  disabled={saving}
                  onClick={() => void save()}
                >
                  {t("onboarding.saveDefault")}
                </Button>
              ) : (
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() => setStepIndex(stepIndex + 1)}
                >
                  {t("onboarding.next")}
                </Button>
              )}
            </div>
          </footer>
        </div>
      </section>
    </div>
  );
}

interface Choice<T extends string> {
  value: T;
  title: string;
  /** One benefit and one limitation, or a single plain hint (spec: "Form fields"). */
  lines: string[];
}

function ChoiceGroup<T extends string>({
  name,
  label,
  options,
  selected,
  onSelect,
}: {
  name: string;
  label: string;
  options: Choice<T>[];
  selected: T;
  onSelect: (value: T) => void;
}) {
  return (
    <div role="radiogroup" aria-label={label} className={styles.choices}>
      {options.map((option) => (
        <label key={option.value} className={styles.choice}>
          <input
            type="radio"
            name={name}
            value={option.value}
            checked={selected === option.value}
            onChange={() => onSelect(option.value)}
          />
          <span>
            <span className={styles.choiceTitle}>{option.title}</span>
            {option.lines.map((line) => (
              <span key={line} className={styles.choiceLine}>
                {line}
              </span>
            ))}
          </span>
        </label>
      ))}
    </div>
  );
}

/**
 * Both permissions on one step, each with the *real* status main returns —
 * never an assumption. Re-checked on window focus, because the grant happens
 * in System Settings, outside this window, and macOS/Electron expose no
 * "permission changed" event (`docs/progress.md`, Phase 4).
 */
function PermissionsStep() {
  const t = useTranslations();
  const [statuses, setStatuses] = useState<Partial<Record<PermissionKind, PermissionState>>>({});
  const [requesting, setRequesting] = useState<PermissionKind | null>(null);

  useEffect(() => {
    let cancelled = false;
    const refresh = (): void => {
      void window.api.permissions.check().then((status) => {
        if (!cancelled) setStatuses({ microphone: status.microphone, screen: status.screen });
      });
    };
    refresh();
    window.addEventListener("focus", refresh);
    return () => {
      cancelled = true;
      window.removeEventListener("focus", refresh);
    };
  }, []);

  const request = async (kind: PermissionKind): Promise<void> => {
    setRequesting(kind);
    try {
      const status = await window.api.permissions.request(kind);
      setStatuses((prev) => ({ ...prev, [kind]: status[kind] }));
    } finally {
      setRequesting(null);
    }
  };

  return (
    <div className={styles.rows}>
      {PERMISSION_KINDS.map((kind) => {
        const status = statuses[kind];
        return (
          <div key={kind} className={styles.row} data-testid={`setup-permission-${kind}`}>
            <div className={styles.choiceTitle}>{t(PERMISSION_TITLE[kind])}</div>
            <p className={styles.choiceLine}>{t(PERMISSION_DESCRIPTION[kind])}</p>
            <p className={styles.status} data-status={status ?? "checking"}>
              {status ? t(PERMISSION_STATUS_LABEL_KEY[status]) : t("onboarding.checkingStatus")}
            </p>
            <div className={styles.actions}>
              {/* Nothing left to grant once the OS says granted. */}
              {status !== undefined && status !== "granted" && (
                <Button
                  type="button"
                  variant="primary"
                  disabled={requesting !== null}
                  onClick={() => void request(kind)}
                >
                  {t("onboarding.grant")}
                </Button>
              )}
              <Button
                type="button"
                variant="ghost"
                onClick={() => void window.api.permissions.openSystemSettings(kind)}
              >
                {t("onboarding.openSettings")}
              </Button>
            </div>
          </div>
        );
      })}
    </div>
  );
}

type TranscriptionEngines = ReturnType<typeof useTranscriptionEngines>;

/**
 * One row, no choice to make (ADR-0025): transcription happens on this Mac,
 * with Parakeet. The checkpoint is downloaded in-app (ADR-0024, PR #90) —
 * the same `ModelDownloadPanel` Settings uses, so progress, cancel, disk
 * space and the "engine missing" case read identically in both places.
 */
function TranscriptStep({ engines }: { engines: TranscriptionEngines }) {
  const t = useTranslations();
  const model = engines.modelFor(LOCAL_TRANSCRIPTION.mode);

  return (
    <div className={styles.rows}>
      <div className={styles.row} data-testid="setup-transcript-row">
        <div className={styles.choiceTitle}>{t("onboarding.transcriptRowTitle")}</div>
        {/* The model name is supporting detail, never the decision itself. */}
        <p className={styles.choiceLine}>
          {`${t("transcriptionEngine.parakeet")} · ${LOCAL_TRANSCRIPTION.label} · ${formatModelSize(LOCAL_TRANSCRIPTION.bytes)}`}
        </p>
        {model === null ? (
          <p className={styles.status} data-status="checking">
            {t("onboarding.transcriptChecking")}
          </p>
        ) : model.onDisk && model.engineReady ? (
          <p className={styles.status} data-status="granted">
            {t("onboarding.transcriptOnDisk")}
          </p>
        ) : (
          <>
            {!model.onDisk && !model.progress && (
              <p className={styles.status} data-status="not-determined">
                {t("onboarding.transcriptNotDownloaded")}
              </p>
            )}
            <ModelDownloadPanel
              model={model}
              pending={engines.pending}
              error={engines.error}
              onDownload={() => engines.download(model.id)}
              onCancel={() => engines.cancel(model.id)}
              showSize={false}
            />
            {!model.onDisk && <p className={styles.note}>{t("onboarding.transcriptBackground")}</p>}
          </>
        )}
      </div>
    </div>
  );
}

/**
 * The review: what will be saved, next to what is actually true on this Mac
 * right now. A saved preference is never shown as "ready".
 */
function ReviewStep({
  draft,
  model,
}: {
  draft: SetupDefaults;
  model: TranscriptionModelState | null;
}) {
  const t = useTranslations();
  const [cloudKeySaved, setCloudKeySaved] = useState<boolean | null>(null);
  const [localReady, setLocalReady] = useState<boolean | null>(null);

  useEffect(() => {
    let cancelled = false;
    if (draft.reasoningMode !== "local-llama") {
      void cloudHasKey(draft.reasoningMode).then((value) => {
        if (!cancelled) setCloudKeySaved(value);
      });
    }
    void window.api.llmModels.available().then((value) => {
      if (!cancelled) setLocalReady(value);
    });
    return () => {
      cancelled = true;
    };
  }, [draft.reasoningMode]);

  const transcript =
    model === null
      ? t("onboarding.statusModelChecking")
      : model.onDisk
        ? model.engineReady
          ? t("onboarding.statusModelReady")
          : t("onboarding.statusModelEngineMissing")
        : model.progress
          ? t("onboarding.statusModelDownloading", {
              received: formatModelSize(model.progress.receivedBytes),
              total: formatModelSize(model.progress.totalBytes),
            })
          : t("onboarding.statusModelMissing");

  const answers =
    draft.reasoningMode !== "local-llama"
      ? cloudKeySaved === null
        ? t("onboarding.checkingStatus")
        : t(cloudKeySaved ? "onboarding.statusCloudKey" : "onboarding.statusCloudNoKey", {
            provider: CLOUD_PROVIDER_NAME[draft.reasoningMode],
          })
      : localReady === null
        ? t("onboarding.checkingStatus")
        : localReady
          ? t("onboarding.statusLocalReady")
          : t("onboarding.statusLocalNotReady");

  return (
    <>
      <dl className={styles.summary}>
        <dt>{t("onboarding.summaryAudio")}</dt>
        <dd>{t(AUDIO_LABEL[draft.audioMode])}</dd>
        <dt>{t("onboarding.summaryTranscript")}</dt>
        <dd data-testid="setup-review-transcript">{transcript}</dd>
        <dt>{t("onboarding.summaryAnswers")}</dt>
        <dd data-testid="setup-review-answers">{answers}</dd>
      </dl>
      <p className={styles.note}>{t("onboarding.savedNote")}</p>
    </>
  );
}

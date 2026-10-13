import { useEffect, useState } from "react";
import { useTranslations } from "@invisible-assistant/i18n";
import type { AudioMode, TranscriptionModelState } from "@shared/types";
import { listAudioInputs } from "@renderer/features/capture/mic-capture";
import { formatModelSize } from "@renderer/features/settings/model-size";
import { cloudProvider, providerName, type CloudMode } from "./answers-step";
import type { SetupDraft, SetupStep } from "./setup-wizard";
import { requiredPermissionsGranted, type PermissionStatuses } from "./use-permission-statuses";
import styles from "./setup-wizard.module.css";

function cloudHasKey(mode: CloudMode): Promise<boolean> {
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
 * The review: what will be saved, next to what is actually true on this Mac
 * right now. A saved preference is never shown as "ready" — the transcript and
 * answers lines read the live model, key and engine state.
 */
export function DoneStep({
  draft,
  permissions,
  model,
  onEdit,
}: {
  draft: SetupDraft;
  permissions: PermissionStatuses;
  model: TranscriptionModelState | null;
  onEdit: (step: SetupStep) => void;
}) {
  const t = useTranslations();
  const [cloudKeySaved, setCloudKeySaved] = useState<boolean | null>(null);
  const [localReady, setLocalReady] = useState<boolean | null>(null);
  const [micLabel, setMicLabel] = useState<string | null>(null);
  const isLocal = draft.reasoningMode === "local-llama";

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

  useEffect(() => {
    let cancelled = false;
    if (draft.microphoneDeviceId !== null) {
      void listAudioInputs()
        .then((inputs) => {
          const match = inputs.find((input) => input.deviceId === draft.microphoneDeviceId);
          if (!cancelled) setMicLabel(match?.label || null);
        })
        .catch(() => {});
    }
    return () => {
      cancelled = true;
    };
  }, [draft.microphoneDeviceId]);

  const mic = micLabel ?? t("onboarding.audioMicDefault");
  const audio: Record<AudioMode, string> = {
    both: t("onboarding.summaryAudioBoth", { mic }),
    microphone: t("onboarding.summaryAudioMic", { mic }),
    system: t("onboarding.summaryAudioSystem"),
  };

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

  const answersChoice = isLocal
    ? t("onboarding.summaryAnswersLocal", { model: draft.localReasoningModelId })
    : t("onboarding.summaryAnswersCloud", {
        model: cloudProvider(draft.reasoningMode as CloudMode).model,
      });
  const answersStatus = !isLocal
    ? cloudKeySaved === null
      ? t("onboarding.checkingStatus")
      : t(cloudKeySaved ? "onboarding.statusCloudKey" : "onboarding.statusCloudNoKey", {
          provider: providerName(draft.reasoningMode as CloudMode),
        })
    : localReady === null
      ? t("onboarding.checkingStatus")
      : localReady
        ? t("onboarding.statusLocalReady")
        : t("onboarding.statusLocalNotReady");

  const rows: {
    step: SetupStep;
    label: string;
    value: string;
    detail?: string;
    testId?: string;
  }[] = [
    {
      step: "permissions",
      label: t("onboarding.summaryPermissions"),
      value: requiredPermissionsGranted(permissions)
        ? t("onboarding.summaryPermissionsAll")
        : t("onboarding.summaryPermissionsMissing"),
    },
    { step: "audio", label: t("onboarding.summaryAudio"), value: audio[draft.audioMode] },
    {
      step: "transcript",
      label: t("onboarding.summaryTranscript"),
      value: transcript,
      testId: "setup-review-transcript",
    },
    {
      step: "answers",
      label: t("onboarding.summaryAnswers"),
      value: answersChoice,
      detail: answersStatus,
      testId: "setup-review-answers",
    },
    {
      step: "profile",
      label: t("onboarding.summaryProfile"),
      value: draft.profileName.trim() || t("onboarding.summaryProfileSkipped"),
    },
  ];

  return (
    <>
      <dl className={styles.panel}>
        {rows.map((row) => (
          <div key={row.step} className={styles.summaryRow}>
            <dt className={styles.summaryLabel}>{row.label}</dt>
            <dd className={styles.summaryValue} data-testid={row.testId}>
              {row.value}
              {row.detail && <span className={styles.itemNote}>{row.detail}</span>}
            </dd>
            <button type="button" className={styles.editLink} onClick={() => onEdit(row.step)}>
              {t("onboarding.summaryEdit")}
              <span className={styles.srOnly}>{` ${row.label}`}</span>
            </button>
          </div>
        ))}
      </dl>
      <p className={styles.note}>{t("onboarding.savedNote")}</p>
    </>
  );
}

import { useEffect, useState, type ReactNode } from "react";
import { AudioLines, Bot, Captions, Mic, Monitor, RefreshCw, type LucideIcon } from "lucide-react";
import { useTranslations, type MessageKey } from "@invisible-assistant/i18n";
import {
  AUDIO_MODES,
  TRANSCRIPTION_OPTIONS,
  type AccountSnapshot,
  type AudioMode,
  type PermissionKind,
  type PermissionState,
} from "@shared/types";
import {
  listAudioInputs,
  onAudioDeviceChange,
  type AudioInput,
} from "@renderer/features/capture/mic-capture";
import { useMicLevel } from "@renderer/features/capture/use-mic-level";
import { ModelDownloadPanel } from "@renderer/features/models/llm-download-panel";
import { useLlmDownloads } from "@renderer/features/models/use-llm-downloads";
import type { useTranscriptionEngines } from "@renderer/features/models/use-transcription-engines";
import { formatModelSize } from "@renderer/features/settings/model-size";
import { Button } from "@renderer/ui/button";
import { Select } from "@renderer/ui/select";
import { cloudProvider, type AnswersWhere, type CloudMode } from "./answers-step";
import { PERMISSION_STATUS_LABEL_KEY } from "./permission-status-label";
import type { usePermissionStatuses } from "./use-permission-statuses";
import styles from "./setup-wizard.module.css";

/**
 * The one transcription choice (ADR-0025: one engine, Parakeet). Picked from
 * the catalog rather than hardcoded, so the checkpoint and size the row's
 * technical details show are the same facts Settings shows.
 */
export const LOCAL_TRANSCRIPTION = TRANSCRIPTION_OPTIONS[0]!;

const AUDIO_LABEL: Record<AudioMode, MessageKey> = {
  both: "settings.audioModeBoth",
  microphone: "settings.audioModeMicrophone",
  system: "settings.audioModeSystem",
};
/** "Both" first: it is the default and the one most calls need. */
const AUDIO_ORDER: readonly AudioMode[] = [
  "both",
  ...AUDIO_MODES.filter((mode) => mode !== "both"),
];

const METER_BARS = 16;

type Tone = "ok" | "warn" | "pending" | "off";
type TranscriptionEngines = ReturnType<typeof useTranscriptionEngines>;
type Permissions = ReturnType<typeof usePermissionStatuses>;

export interface ReadinessStageProps {
  permissions: Permissions;
  engines: TranscriptionEngines;
  audioMode: AudioMode;
  microphoneDeviceId: string | null;
  onAudioMode: (mode: AudioMode) => void;
  onMicrophone: (deviceId: string | null) => void;
  where: AnswersWhere | null;
  ownProvider: CloudMode;
  localModelId: string;
  /** The selected own-key provider's stored key, read live; `null` while it is read. */
  ownKeySaved: boolean | null;
  account: AccountSnapshot | null;
  onChangeAnswers: () => void;
}

/**
 * Stage 2, Get ready (brief §11.5): one readiness list that replaces the old
 * Permissions, Audio and Transcript steps. Every status is the live answer of
 * the OS or main — a permission as `permissions.check()` returns it, the
 * transcription checkpoint from `transcription.engines()`, the answers key
 * from the credentials API — never a saved preference. Nothing here blocks
 * Continue: Home gates Start on real readiness.
 */
export function ReadinessStage(props: ReadinessStageProps) {
  const t = useTranslations();
  return (
    <>
      <ul className={styles.readyList} aria-label={t("onboarding.readyListLabel")}>
        <MicrophoneRow {...props} />
        <CallAudioRow {...props} />
        <ScreenRow permissions={props.permissions} />
        <TranscriptionRow engines={props.engines} />
        <AnswersRow {...props} />
      </ul>
      <RelaunchNotice owed={props.permissions.screenRelaunchOwed} />
      <p className={styles.note}>{t("onboarding.readyDataNote")}</p>
    </>
  );
}

function ReadyRow({
  testId,
  icon: Icon,
  title,
  tone,
  status,
  note,
  actions,
  children,
}: {
  testId: string;
  icon: LucideIcon;
  title: string;
  tone: Tone;
  status: string;
  note: string;
  actions?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <li className={styles.readyRow} data-testid={testId}>
      <span className={styles.permIcon} data-granted={tone === "ok"}>
        <Icon size={17} aria-hidden="true" />
      </span>
      <div className={styles.grow}>
        <div className={styles.readyHead}>
          <span className={styles.itemTitle}>{title}</span>
          <span className={styles.readyStatus} data-tone={tone}>
            <span className={styles.dot} data-tone={tone} aria-hidden="true" />
            {status}
          </span>
        </div>
        <p className={styles.itemNote}>{note}</p>
        {children}
      </div>
      {actions && <div className={styles.permActions}>{actions}</div>}
    </li>
  );
}

/** Allow (the OS prompt) and, because macOS never prompts again after a "no", Open System Settings. */
function PermissionActions({
  kind,
  status,
  permissions,
}: {
  kind: PermissionKind;
  status: PermissionState | undefined;
  permissions: Permissions;
}) {
  const t = useTranslations();
  if (status === undefined || status === "granted" || status === "unavailable") return null;
  return (
    <>
      <Button
        type="button"
        variant="secondary"
        disabled={permissions.requesting !== null}
        onClick={() => void permissions.request(kind)}
      >
        {t("onboarding.allow")}
      </Button>
      <Button
        type="button"
        variant="ghost"
        onClick={() => void window.api.permissions.openSystemSettings(kind)}
      >
        {t("onboarding.openSettings")}
      </Button>
    </>
  );
}

/** A permission the OS has not granted, in the words the OS state means — never an assumed grant. */
function permissionNotGranted(status: PermissionState | undefined): {
  tone: Tone;
  key: MessageKey;
} {
  if (status === undefined) return { tone: "pending", key: "onboarding.checkingStatus" };
  if (status === "not-determined") return { tone: "warn", key: "onboarding.notAllowedYet" };
  return {
    tone: status === "unavailable" ? "off" : "warn",
    key: PERMISSION_STATUS_LABEL_KEY[status],
  };
}

function useNotGranted(): (status: PermissionState | undefined) => { tone: Tone; text: string } {
  const t = useTranslations();
  return (status) => {
    const { tone, key } = permissionNotGranted(status);
    return { tone, text: t(key) };
  };
}

function MicrophoneRow({
  permissions,
  audioMode,
  microphoneDeviceId,
  onMicrophone,
}: ReadinessStageProps) {
  const t = useTranslations();
  const notGranted = useNotGranted();
  const status = permissions.statuses.microphone;
  const granted = status === "granted";
  const [inputs, setInputs] = useState<AudioInput[]>([]);
  // The meter waits for the device list: opening the default first and the
  // saved device once it is listed would be two `getUserMedia` calls. Reset
  // when the grant changes, because device ids are only real once granted.
  const [inputsRead, setInputsRead] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setInputsRead(false);
    const refresh = (): void => {
      void listAudioInputs()
        .then((list) => {
          if (!cancelled) setInputs(list);
        })
        .catch(() => {})
        .finally(() => {
          if (!cancelled) setInputsRead(true);
        });
    };
    refresh();
    const unsubscribe = onAudioDeviceChange(refresh);
    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, [granted]);

  // A saved device that is not plugged in is shown as the system default —
  // the same fallback capture itself makes.
  const listed = inputs.find((input) => input.deviceId === microphoneDeviceId);
  const selected = listed ? microphoneDeviceId : null;
  const deviceName = listed?.label || t("onboarding.audioMicDefault");
  const listening = granted && audioMode !== "system";
  const { level, status: levelStatus } = useMicLevel(selected, listening && inputsRead);
  const lit = Math.round(level * METER_BARS);

  // "Heard you" is evidence from the meter, per device: a device existing is not.
  const [heardOn, setHeardOn] = useState<string | null | undefined>(undefined);
  useEffect(() => {
    if (listening && level > 0) setHeardOn(selected);
  }, [listening, level, selected]);
  const heard = heardOn !== undefined && heardOn === selected;

  const state = granted
    ? {
        tone: "ok" as Tone,
        text: t(heard ? "onboarding.micHeard" : "onboarding.micAllowed", { device: deviceName }),
      }
    : notGranted(status);

  return (
    <ReadyRow
      testId="setup-ready-microphone"
      icon={Mic}
      title={t("onboarding.micTitle")}
      tone={state.tone}
      status={state.text}
      note={t(status === "denied" ? "onboarding.micNoteDenied" : "onboarding.micNote")}
      actions={<PermissionActions kind="microphone" status={status} permissions={permissions} />}
    >
      {granted && (
        <div className={styles.rowControl}>
          <Select
            className={styles.micSelect}
            aria-label={t("onboarding.audioMicLabel")}
            value={selected ?? ""}
            disabled={audioMode === "system"}
            onChange={(event) =>
              onMicrophone(event.target.value === "" ? null : event.target.value)
            }
          >
            <option value="">{t("onboarding.audioMicDefault")}</option>
            {inputs.map((input, index) => (
              <option key={input.deviceId} value={input.deviceId}>
                {input.label || `${t("onboarding.audioMicLabel")} ${index + 1}`}
              </option>
            ))}
          </Select>
          {listening && (
            <div
              className={styles.meter}
              role="meter"
              aria-label={t("onboarding.audioLevelLabel")}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={Math.round(level * 100)}
              data-testid="setup-mic-meter"
            >
              {Array.from({ length: METER_BARS }, (_, index) => (
                <span key={index} className={styles.bar} data-lit={index < lit} />
              ))}
            </div>
          )}
        </div>
      )}
      {listening && levelStatus === "unavailable" && (
        <p className={styles.warn} role="alert">
          {t("onboarding.audioMicUnavailable")}
        </p>
      )}
    </ReadyRow>
  );
}

function CallAudioRow({ permissions, audioMode, onAudioMode }: ReadinessStageProps) {
  const t = useTranslations();
  const notGranted = useNotGranted();
  const status = permissions.statuses.screen;
  const state =
    status === "granted"
      ? {
          tone: "ok" as Tone,
          text: t("onboarding.callAllowed", { permission: t("permissions.screen") }),
        }
      : notGranted(status);
  // Name the macOS permission (ADR-0011) before it is granted too: that is the word System Settings uses.
  const text =
    status === "granted" || status === undefined
      ? state.text
      : `${state.text} · ${t("permissions.screen")}`;

  return (
    <ReadyRow
      testId="setup-ready-call-audio"
      icon={AudioLines}
      title={t("onboarding.callTitle")}
      tone={state.tone}
      status={text}
      note={t(status === "denied" ? "onboarding.callNoteDenied" : "onboarding.callNote")}
      actions={<PermissionActions kind="screen" status={status} permissions={permissions} />}
    >
      <label className={styles.rowControl}>
        <span className={styles.fieldLabel}>{t("onboarding.audioListenLabel")}</span>
        <Select
          aria-label={t("onboarding.audioListenLabel")}
          value={audioMode}
          onChange={(event) => onAudioMode(event.target.value as AudioMode)}
        >
          {AUDIO_ORDER.map((mode) => (
            <option key={mode} value={mode}>
              {t(AUDIO_LABEL[mode])}
            </option>
          ))}
        </Select>
      </label>
    </ReadyRow>
  );
}

/**
 * macOS applies Screen & System Audio Recording only after Yui relaunches. The
 * notice appears when the grant is seen to change during this setup (not when
 * it was already there; `usePermissionStatuses` tracks that), because that is
 * the moment the relaunch is owed.
 * There is no relaunch IPC yet, so "Relaunch now" is disabled and says so:
 * the person quits and reopens Yui themselves (design: simulated).
 */
function RelaunchNotice({ owed }: { owed: boolean }) {
  const t = useTranslations();
  if (!owed) return null;
  return (
    <div className={styles.relaunch} role="status" data-testid="setup-relaunch-notice">
      <RefreshCw size={16} aria-hidden="true" />
      <div className={styles.grow}>
        <div className={styles.itemTitle}>{t("onboarding.relaunchTitle")}</div>
        <p className={styles.itemNote}>{t("onboarding.relaunchBody")}</p>
      </div>
      <Button type="button" variant="primary" disabled>
        {t("onboarding.relaunchNow")}
      </Button>
      <span className={styles.illustrative}>{t("onboarding.relaunchSimulated")}</span>
    </div>
  );
}

/**
 * Read-only: the display a screenshot would come from. Selecting one captures
 * nothing. A screenshot needs the same Screen & System Audio Recording grant
 * as call audio, so the tone follows that permission — pending until the
 * display list has answered.
 */
function ScreenRow({ permissions }: { permissions: Permissions }) {
  const t = useTranslations();
  const notGranted = useNotGranted();
  const [name, setName] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void window.api.capture
      .listDisplays()
      .then((displays) => {
        const primary = displays.find((display) => display.isPrimary) ?? displays[0];
        if (!cancelled) setName(primary?.name || null);
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setLoaded(true);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const status = permissions.statuses.screen;
  const display = name ?? t("onboarding.screenPrimaryFallback");
  const state: { tone: Tone; text: string } = !loaded
    ? { tone: "pending", text: t("onboarding.checkingStatus") }
    : status === "granted"
      ? { tone: "ok", text: display }
      : status === undefined
        ? { tone: "pending", text: display }
        : { tone: notGranted(status).tone, text: `${display} · ${notGranted(status).text}` };

  return (
    <ReadyRow
      testId="setup-ready-screen"
      icon={Monitor}
      title={t("onboarding.screenTitle")}
      tone={state.tone}
      status={state.text}
      note={t("onboarding.screenNote")}
    />
  );
}

/** Parakeet's checkpoint, downloaded in main with the panel Settings uses: it keeps going after the wizard closes. */
function TranscriptionRow({ engines }: { engines: TranscriptionEngines }) {
  const t = useTranslations();
  const [details, setDetails] = useState(false);
  const model = engines.modelFor(LOCAL_TRANSCRIPTION.mode);

  const state: { tone: Tone; text: string } =
    model === null
      ? { tone: "pending", text: t("onboarding.transcriptChecking") }
      : model.onDisk
        ? model.engineReady
          ? { tone: "ok", text: t("onboarding.transcriptReady") }
          : { tone: "warn", text: t("onboarding.transcriptEngineMissing") }
        : model.progress
          ? {
              tone: "pending",
              text: t("onboarding.transcriptPreparing", {
                received: formatModelSize(model.progress.receivedBytes),
                total: formatModelSize(model.progress.totalBytes),
              }),
            }
          : {
              tone: "warn",
              text: t("onboarding.transcriptNotDownloaded", {
                size: formatModelSize(model.bytes),
              }),
            };

  return (
    <ReadyRow
      testId="setup-ready-transcription"
      icon={Captions}
      title={t("onboarding.transcriptTitle")}
      tone={state.tone}
      status={state.text}
      note={t("onboarding.transcriptNote")}
    >
      {model !== null && !(model.onDisk && model.engineReady) && (
        <ModelDownloadPanel
          model={model}
          pending={engines.pending}
          error={engines.error}
          onDownload={() => engines.download(model.id)}
          onCancel={() => engines.cancel(model.id)}
          showSize={false}
        />
      )}
      <button
        type="button"
        className={styles.linkButton}
        aria-expanded={details}
        onClick={() => setDetails((open) => !open)}
      >
        {t("onboarding.technicalDetails")}
      </button>
      {details && (
        <dl className={styles.techDetails}>
          <dt>{t("onboarding.techCheckpoint")}</dt>
          <dd>{LOCAL_TRANSCRIPTION.label}</dd>
          <dt>{t("onboarding.techEngine")}</dt>
          <dd>{t("transcriptionEngine.parakeet")}</dd>
          <dt>{t("onboarding.techSize")}</dt>
          <dd>{formatModelSize(LOCAL_TRANSCRIPTION.bytes)}</dd>
        </dl>
      )}
    </ReadyRow>
  );
}

/** Stage 1's outcome, live: the account for Cloud, the stored key for own key, or the chosen local model's own state. */
function AnswersRow({
  where,
  ownProvider,
  localModelId,
  ownKeySaved,
  account,
  onChangeAnswers,
}: ReadinessStageProps) {
  const t = useTranslations();
  const { models, loaded } = useLlmDownloads();
  const local = models.find((model) => model.entry.id === localModelId) ?? null;

  let state: { tone: Tone; text: string };
  let note = "";
  if (where === "cloud") {
    const status = account?.state.status;
    note = t("onboarding.answersCloudSimulatedNote");
    state =
      account === null
        ? { tone: "pending", text: t("onboarding.checkingStatus") }
        : status === "signed-in"
          ? { tone: "warn", text: t("onboarding.answersCloudSignedIn") }
          : { tone: "warn", text: t("onboarding.answersCloudSignedOut") };
  } else if (where === "own-key") {
    const provider = cloudProvider(ownProvider);
    note = provider.model;
    state =
      ownKeySaved === null
        ? { tone: "pending", text: t("onboarding.checkingStatus") }
        : ownKeySaved
          ? { tone: "ok", text: t("onboarding.answersKeySaved", { provider: provider.company }) }
          : {
              tone: "warn",
              text: t("onboarding.answersKeyMissing", { provider: provider.company }),
            };
  } else if (where === "local") {
    note = localModelId;
    state =
      local === null
        ? loaded
          ? { tone: "warn", text: t("onboarding.answersLocalUnknown") }
          : { tone: "pending", text: t("onboarding.checkingStatus") }
        : local.ready
          ? { tone: "ok", text: t("onboarding.answersLocalReady") }
          : local.progress
            ? {
                tone: "pending",
                text: t("onboarding.answersLocalDownloading", {
                  received: formatModelSize(local.progress.receivedBytes),
                  total: formatModelSize(local.progress.totalBytes),
                }),
              }
            : { tone: "warn", text: t("onboarding.answersLocalMissing") };
  } else {
    state = { tone: "warn", text: t("onboarding.answersNotChosen") };
  }

  return (
    <ReadyRow
      testId="setup-ready-answers"
      icon={Bot}
      title={t("onboarding.answersRowTitle")}
      tone={state.tone}
      status={state.text}
      note={note}
      actions={
        <Button type="button" variant="ghost" onClick={onChangeAnswers}>
          {t("onboarding.change")}
        </Button>
      }
    />
  );
}

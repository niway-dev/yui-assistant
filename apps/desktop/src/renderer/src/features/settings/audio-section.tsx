import { Captions, Disc, Mic, Monitor, Volume2 } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { useTranslations } from "@invisible-assistant/i18n";
import {
  AUDIO_MODES,
  isAudioMode,
  type CaptureDisplayOption,
  type PermissionKind,
  type PermissionState,
  type PermissionStatus,
} from "@shared/types";
import { useSettings } from "@renderer/app/settings-store";
import { PERMISSION_STATUS_LABEL_KEY } from "@renderer/features/onboarding/permission-status-label";
import { Button } from "@renderer/ui/button";
import { Select } from "@renderer/ui/select";
import styles from "./audio-section.module.css";
import { CallAudioConsentSheet, useRetentionLabel } from "./call-audio-consent-sheet";
import { SettingsCard, SettingsFootnote, SettingsRow, Switch } from "./settings-primitives";

/** Message keys, mapped explicitly so a new value fails to compile until translated. */
const AUDIO_MODE_LABEL = {
  system: "settings.audioModeSystem",
  microphone: "settings.audioModeMicrophone",
  both: "settings.audioModeBoth",
} as const;

/** `""` stands for "primary display" (`captureDisplayId: null`) — `<select>` values are always strings, so `null` needs a real sentinel rather than being unrepresentable. */
const PRIMARY_DISPLAY_VALUE = "";

export interface AudioSectionProps {
  /** The OS permission status the page read on mount; `null` while it is still being read. */
  permissionStatus: PermissionStatus | null;
}

/** The macOS status beside a row's title: granted is "Allowed"; anything else keeps the OS's own word. */
function PermissionStatusLabel({ state }: { state: PermissionState | undefined }) {
  const t = useTranslations();
  const tone =
    state === undefined
      ? "neutral"
      : state === "granted"
        ? "ok"
        : state === "unavailable"
          ? "neutral"
          : "warn";
  const text =
    state === undefined
      ? t("settings.audioPermissionChecking")
      : state === "granted"
        ? t("settings.audioPermissionAllowed")
        : t(PERMISSION_STATUS_LABEL_KEY[state]);
  return (
    <span className={styles.status} data-tone={tone}>
      <span className={styles.dot} aria-hidden="true" />
      {text}
    </span>
  );
}

function Tile({ children, recording = false }: { children: ReactNode; recording?: boolean }) {
  return (
    <span className={styles.tile} data-recording={recording || undefined} aria-hidden="true">
      {children}
    </span>
  );
}

/** "On" in the recording red while audio is kept; nothing at all otherwise (App 7 design: red means "kept right now"). */
function SaveCallAudioBadge({ on }: { on: boolean }) {
  const t = useTranslations();
  if (!on) return null;
  return (
    <span className={styles.saveBadge} data-on="true" data-testid="save-call-audio-badge">
      <span className={styles.saveBadgeDot} aria-hidden="true" />
      {t("settings.saveCallAudioBadgeOn")}
    </span>
  );
}

function RowTitle({ children, state }: { children: ReactNode; state?: PermissionState | null }) {
  return (
    <span className={styles.titleLine}>
      {children}
      {state !== null && <PermissionStatusLabel state={state} />}
    </span>
  );
}

/** Settings › Audio and screen: what Yui hears and sees, with macOS's real permission status on each row. */
export function AudioSection({ permissionStatus }: AudioSectionProps) {
  const t = useTranslations();
  const { settings, setAudioMode, setCaptureDisplayId, setSaveCallAudio, setLiveCaptions } =
    useSettings();
  const [consenting, setConsenting] = useState(false);
  const retention = useRetentionLabel(settings.callAudioRetentionDays);
  const [displays, setDisplays] = useState<CaptureDisplayOption[]>([]);
  useEffect(() => {
    void window.api.capture.listDisplays().then(setDisplays);
  }, []);

  const microphone = permissionStatus?.microphone;
  const screen = permissionStatus?.screen;
  // Once macOS has said "no" it never prompts again, so the only way forward is its privacy pane.
  const canOpenSettings = (state: PermissionState | undefined) =>
    state === "denied" || state === "not-determined";
  const openSettings = (kind: PermissionKind) => () =>
    void window.api.permissions.openSystemSettings(kind);

  return (
    <>
      <SettingsCard data-testid="settings-audio-card">
        {/* No device select: the saved microphone is a setup-wizard choice
          (`microphoneDeviceId` has no Settings setter), so this row only
          reports the permission. */}
        <SettingsRow
          data-testid="settings-audio-microphone"
          leading={
            <Tile>
              <Mic size={15} />
            </Tile>
          }
          title={<RowTitle state={microphone}>{t("permissions.microphone")}</RowTitle>}
          description={t("settings.audioMicrophoneDescription")}
          control={
            canOpenSettings(microphone) && (
              <Button type="button" variant="secondary" onClick={openSettings("microphone")}>
                {t("onboarding.openSettings")}
              </Button>
            )
          }
        />

        {/* No permission status here: macOS has no separate "call audio"
          permission the app reads — only Microphone and Screen. */}
        <SettingsRow
          data-testid="settings-audio-call"
          leading={
            <Tile>
              <Volume2 size={15} />
            </Tile>
          }
          title={<RowTitle state={null}>{t("settings.audioMode")}</RowTitle>}
          description={t("settings.audioCallAudioDescription")}
          control={
            <Select
              className={styles.select}
              value={settings.audioMode}
              aria-label={t("settings.audioMode")}
              onChange={(event) => {
                const next = event.target.value;
                if (isAudioMode(next)) void setAudioMode(next);
              }}
            >
              {AUDIO_MODES.map((mode) => (
                <option key={mode} value={mode}>
                  {t(AUDIO_MODE_LABEL[mode])}
                </option>
              ))}
            </Select>
          }
        />

        {/* Off by default. The first time it goes on, the consent sheet comes
          first; turning it off never asks. The "On" badge is the only red on the
          page and exists only while audio is kept; the retention line is
          always there, so "off" still says what "on" would mean. */}
        <SettingsRow
          data-testid="settings-audio-save"
          leading={
            <Tile recording={settings.saveCallAudio}>
              <Disc size={15} />
            </Tile>
          }
          title={
            <span className={styles.titleLine}>
              {t("settings.saveCallAudioTitle")}
              <SaveCallAudioBadge on={settings.saveCallAudio} />
            </span>
          }
          description={
            <>
              <span className={styles.helperLine}>
                {settings.saveCallAudio
                  ? t("settings.saveCallAudioOn")
                  : t("settings.saveCallAudioOff")}
              </span>
              <span className={styles.helperLine}>
                {t("settings.saveCallAudioKept", { retention })}
              </span>
            </>
          }
          control={
            <Switch
              checked={settings.saveCallAudio}
              label={t("settings.saveCallAudioTitle")}
              onCheckedChange={(next) => {
                if (next && !settings.callAudioConsentAcknowledged) {
                  setConsenting(true);
                  return;
                }
                void setSaveCallAudio(next);
              }}
            />
          }
        />

        {/* Off by default. Global and read live, so it also applies to the call
          in progress. */}
        <SettingsRow
          data-testid="settings-audio-captions"
          leading={
            <Tile>
              <Captions size={15} />
            </Tile>
          }
          title={t("settings.liveCaptionsTitle")}
          description={t("settings.liveCaptionsDescription")}
          control={
            <Switch
              checked={settings.liveCaptions}
              label={t("settings.liveCaptionsTitle")}
              onCheckedChange={(next) => void setLiveCaptions(next)}
            />
          }
        />

        {/* 09-reimplementation-reference.md §3: chosen here, never prompted
          for at session start. */}
        <SettingsRow
          data-testid="settings-audio-screen"
          leading={
            <Tile>
              <Monitor size={15} />
            </Tile>
          }
          title={<RowTitle state={screen}>{t("settings.audioScreenTitle")}</RowTitle>}
          description={
            canOpenSettings(screen)
              ? t("settings.audioScreenNeedsAccess")
              : t("settings.audioScreenDescription")
          }
          control={
            <div className={styles.controls}>
              {canOpenSettings(screen) && (
                <Button type="button" variant="secondary" onClick={openSettings("screen")}>
                  {t("onboarding.openSettings")}
                </Button>
              )}
              <Select
                className={styles.select}
                value={settings.captureDisplayId ?? PRIMARY_DISPLAY_VALUE}
                aria-label={t("settings.captureDisplay")}
                onChange={(event) => {
                  const next = event.target.value;
                  void setCaptureDisplayId(next === PRIMARY_DISPLAY_VALUE ? null : next);
                }}
              >
                <option value={PRIMARY_DISPLAY_VALUE}>{t("settings.captureDisplayPrimary")}</option>
                {displays.map((display) => (
                  <option key={display.id} value={display.id}>
                    {display.label}
                  </option>
                ))}
              </Select>
            </div>
          }
        />
      </SettingsCard>
      <SettingsFootnote>{t("settings.audioFootnote")}</SettingsFootnote>
      {consenting && (
        <CallAudioConsentSheet
          retentionDays={settings.callAudioRetentionDays}
          title={t("settings.consentTitle")}
          confirmLabel={t("settings.consentConfirm")}
          declineLabel={t("settings.consentDecline")}
          onDecline={() => setConsenting(false)}
          onConfirm={() => {
            setConsenting(false);
            void setSaveCallAudio(true, true);
          }}
        />
      )}
    </>
  );
}

import { useTranslations } from "@invisible-assistant/i18n";
import { useEffect, useState, useSyncExternalStore } from "react";
import { Select } from "@renderer/ui/select";
import type { CaptureDisplayOption } from "@shared/types";
import { captureEngine } from "./capture-engine";
import { listAudioInputs, onAudioDeviceChange } from "./mic-capture";
import styles from "./source-picker.module.css";

function useCaptureSnapshot() {
  return useSyncExternalStore(
    captureEngine.subscribe,
    captureEngine.getSnapshot,
    captureEngine.getSnapshot,
  );
}

/** The audio inputs the OS lists, kept current as devices come and go. */
function useAudioInputs(): Array<{ deviceId: string; label: string }> {
  const [inputs, setInputs] = useState<Array<{ deviceId: string; label: string }>>([]);
  useEffect(() => {
    let cancelled = false;
    const refresh = (): void => {
      void listAudioInputs()
        .then((list) => {
          if (!cancelled) setInputs(list);
        })
        .catch(() => {});
    };
    refresh();
    const unsubscribe = onAudioDeviceChange(refresh);
    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, []);
  return inputs;
}

/**
 * The session toolbar's microphone picker (owner decision 2026-10-13):
 * switches the live capture to another input without ending the session.
 * Capture then stays on the chosen device, and says so when it disappears.
 * Renders nothing unless capture is running with the microphone wanted.
 */
export function MicPicker() {
  const t = useTranslations();
  const snapshot = useCaptureSnapshot();
  const inputs = useAudioInputs();
  const [failed, setFailed] = useState(false);
  if (!snapshot.isRunning || snapshot.captureState.mic === "available") return null;

  const current = snapshot.micDeviceId ?? "";
  const listed = inputs.some((input) => input.deviceId === current);
  return (
    <div className={styles.picker}>
      <Select
        aria-label={t("widget.sourceMic")}
        className={styles.select}
        value={current}
        onChange={(event) => {
          setFailed(false);
          void captureEngine.switchMic(event.target.value || null).then((ok) => setFailed(!ok));
        }}
      >
        {/* The device capture is pinned to stays visible after it leaves the
            OS list — "disconnected", not silently replaced by another name. */}
        {!listed && (
          <option value={current}>
            {current ? t("widget.sourceDisconnected") : t("widget.sourceDefault")}
          </option>
        )}
        {inputs.map((input, index) => (
          <option key={input.deviceId} value={input.deviceId}>
            {input.label || t("widget.sourceUnnamedMic", { number: index + 1 })}
          </option>
        ))}
      </Select>
      {failed && (
        <p className={styles.error} role="status">
          {t("widget.sourceSwitchFailed")}
        </p>
      )}
    </div>
  );
}

/**
 * The display system audio is captured from, switchable mid-session. Shows
 * the plain label it replaces whenever capture is not running with system
 * audio wanted.
 */
export function DisplayPicker({ fallbackLabel }: { fallbackLabel: string }) {
  const t = useTranslations();
  const snapshot = useCaptureSnapshot();
  const [displays, setDisplays] = useState<CaptureDisplayOption[]>([]);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let cancelled = false;
    void window.api.capture.listDisplays().then((list) => {
      if (!cancelled) setDisplays(list);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  if (!snapshot.isRunning || snapshot.captureState.system === "available" || displays.length < 2) {
    return <span>{fallbackLabel}</span>;
  }
  return (
    <div className={styles.picker}>
      <Select
        aria-label={t("widget.sourceCall")}
        className={styles.select}
        value={snapshot.captureDisplayId ?? ""}
        onChange={(event) => {
          setFailed(false);
          void captureEngine.switchDisplay(event.target.value || null).then((ok) => setFailed(!ok));
        }}
      >
        <option value="">{t("widget.primaryDisplay")}</option>
        {displays.map((display) => (
          <option key={display.id} value={display.id}>
            {display.label}
          </option>
        ))}
      </Select>
      {failed && (
        <p className={styles.error} role="status">
          {t("widget.sourceSwitchFailed")}
        </p>
      )}
    </div>
  );
}

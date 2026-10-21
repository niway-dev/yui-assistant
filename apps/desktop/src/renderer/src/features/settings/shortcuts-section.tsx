import { useState } from "react";
import { useHotkeyRecorder } from "@tanstack/react-hotkeys";
import { useTranslations } from "@invisible-assistant/i18n";
import {
  SHORTCUT_DEFINITIONS,
  type Platform,
  type ShortcutAction,
  type ShortcutDefinition,
} from "@shared/types";
import { usePlatform } from "@renderer/app/platform-context";
import { useShortcuts } from "@renderer/app/shortcuts-context";
import { Button } from "@renderer/ui/button";
import { formatAccelerator, recordedHotkeyToAccelerator } from "./shortcut-accelerator";
import styles from "./shortcuts-section.module.css";
import { SettingsCard, SettingsFootnote, SettingsRow } from "./settings-primitives";

/**
 * One shared `useHotkeyRecorder` for the whole section, not one per row.
 *
 * `HotkeyRecorder` attaches a real `document`-level `keydown` listener the
 * moment `startRecording()` is called and only detaches it on
 * stop/cancel/unmount. A per-row instance would mean a second row's "Record"
 * click adds a *second* listener without first removing the first row's
 * (nothing tells the still-recording row to stop) — capture-phase listeners
 * on the same target don't call each other off (`stopPropagation` doesn't
 * stop sibling listeners; only `stopImmediatePropagation` would, and the
 * library doesn't call that), so the same keydown would be recorded as two
 * different rows' new binding at once. One recorder, gated by which action
 * is "currently being recorded," makes that structurally impossible instead
 * of relying on UI discipline to avoid it.
 */
export function ShortcutsSection() {
  const t = useTranslations();
  const platform = usePlatform();
  const { shortcuts, status, updateShortcut, suspend, resume } = useShortcuts();
  const [recordingAction, setRecordingAction] = useState<ShortcutAction | null>(null);

  const finishRecording = async (): Promise<void> => {
    setRecordingAction(null);
    await resume();
  };

  const recorder = useHotkeyRecorder({
    onRecord: (hotkey) => {
      void handleRecorded(hotkey);
    },
    onCancel: () => {
      void finishRecording();
    },
  });

  const handleRecorded = async (hotkey: string): Promise<void> => {
    const action = recordingAction;
    try {
      const accelerator = recordedHotkeyToAccelerator(hotkey);
      if (action && accelerator) {
        await updateShortcut(action, accelerator);
      }
    } finally {
      // Regardless of success, an unrecognized combo, or a cancellation:
      // a stuck-suspended shortcut subsystem would silently break every
      // other global shortcut in the app, which is worse than any single
      // failed rebinding.
      await finishRecording();
    }
  };

  const startRecording = (action: ShortcutAction): void => {
    setRecordingAction(action);
    void suspend();
    recorder.startRecording();
  };

  return (
    <>
      <SettingsCard data-testid="settings-shortcuts-card">
        {SHORTCUT_DEFINITIONS.map((definition: ShortcutDefinition) => (
          <ShortcutRow
            key={definition.action}
            definition={definition}
            accelerator={shortcuts[definition.action]}
            platform={platform}
            registered={status[definition.action]}
            isRecording={recordingAction === definition.action}
            recordingDisabled={recordingAction !== null && recordingAction !== definition.action}
            onStartRecording={() => startRecording(definition.action)}
            onCancelRecording={() => recorder.cancelRecording()}
          />
        ))}
      </SettingsCard>
      {/* True because every accelerator here goes through `globalShortcut.register` in main (ADR-0049). */}
      <SettingsFootnote>{t("shortcuts.footnote")}</SettingsFootnote>
    </>
  );
}

interface ShortcutRowProps {
  definition: ShortcutDefinition;
  accelerator: string;
  platform: Platform;
  registered: boolean;
  isRecording: boolean;
  recordingDisabled: boolean;
  onStartRecording: () => void;
  onCancelRecording: () => void;
}

function ShortcutRow({
  definition,
  accelerator,
  platform,
  registered,
  isRecording,
  recordingDisabled,
  onStartRecording,
  onCancelRecording,
}: ShortcutRowProps) {
  const t = useTranslations();

  return (
    <SettingsRow
      data-testid={`settings-shortcut-${definition.action}`}
      title={t(definition.label)}
      description={
        <>
          {t(definition.description)}
          {!registered && (
            <span className={styles.warning} role="alert">
              {t("shortcuts.notRegistered")}
            </span>
          )}
        </>
      }
      control={
        <div className={styles.controls}>
          <kbd className={styles.keycap} data-recording={isRecording || undefined}>
            {isRecording ? t("shortcuts.recording") : formatAccelerator(accelerator, platform)}
          </kbd>
          {isRecording ? (
            <Button type="button" variant="ghost" onClick={onCancelRecording}>
              {t("common.cancel")}
            </Button>
          ) : (
            <Button
              type="button"
              variant="ghost"
              onClick={onStartRecording}
              disabled={recordingDisabled}
            >
              {t("shortcuts.change")}
            </Button>
          )}
        </div>
      }
    />
  );
}

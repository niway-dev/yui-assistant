import { useCallback, useEffect, useState } from "react";
import { useSettings } from "@renderer/app/settings-store";
import type { CallRecordingIndicator } from "@renderer/features/recording/session-recorder";

/** How long the rail's first-save note stays up by itself. */
export const FIRST_SAVE_NOTE_MS = 10_000;

/**
 * The rail's one-time note on the first call that saves audio ("Saving audio.
 * Say so to the people on the call if you need to."): up for the first
 * {@link FIRST_SAVE_NOTE_MS} of that call, or until Got it, then never again
 * (`callAudioFirstStartNoteSeen`). A call that saves nothing never shows it
 * and never uses it up; a call that ends before the 10 s leaves it for the
 * next one.
 *
 * `shown` is whether the rail can display the note right now (the expanded
 * rail; the slim rail keeps only the red dot). The clock runs only while it
 * is on screen: a saved call that starts with the rail collapsed keeps the
 * note for the moment the rail expands, instead of using it up unseen.
 */
export function useFirstSaveNote(
  recording: CallRecordingIndicator,
  shown: boolean,
): {
  visible: boolean;
  dismiss: () => void;
} {
  const { settings, dismissCallAudioFirstStartNote } = useSettings();
  // Hidden here at once; the write reaches every window through main.
  const [dismissed, setDismissed] = useState(false);
  const visible =
    shown && recording !== "off" && !settings.callAudioFirstStartNoteSeen && !dismissed;

  const dismiss = useCallback((): void => {
    setDismissed(true);
    void dismissCallAudioFirstStartNote();
  }, [dismissCallAudioFirstStartNote]);

  useEffect(() => {
    if (!visible) return;
    const timer = setTimeout(dismiss, FIRST_SAVE_NOTE_MS);
    return () => clearTimeout(timer);
  }, [visible, dismiss]);

  return { visible, dismiss };
}

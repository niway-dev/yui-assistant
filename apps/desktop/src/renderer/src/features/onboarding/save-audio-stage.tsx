import type { CallAudioRetentionDays } from "@shared/types";
import {
  CallAudioFacts,
  SaveCallAudioSwitch,
} from "@renderer/features/settings/call-audio-consent-sheet";
import styles from "./setup-wizard.module.css";

export interface SaveAudioStageProps {
  retentionDays: CallAudioRetentionDays;
  /** The switch: preselected on, the answer Continue gives. */
  saveAudio: boolean;
  onSaveAudio: (next: boolean) => void;
}

/**
 * Stage 3, "Save call audio" (App 7 Save Call Audio design): the decision
 * meets the person at setup, preselected on. The facts, the responsibility
 * line and the switch are the same components Home's sheet and Settings use;
 * the wizard's header carries the title and its footer the buttons.
 */
export function SaveAudioStage({ retentionDays, saveAudio, onSaveAudio }: SaveAudioStageProps) {
  return (
    <div className={styles.audioStage} data-testid="setup-save-audio">
      <CallAudioFacts retentionDays={retentionDays} variant="full" />
      <SaveCallAudioSwitch checked={saveAudio} onCheckedChange={onSaveAudio} />
    </div>
  );
}

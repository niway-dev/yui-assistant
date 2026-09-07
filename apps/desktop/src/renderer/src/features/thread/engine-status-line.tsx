import { useTranslations } from "@invisible-assistant/i18n";
import { useTranscriptionState } from "@renderer/features/transcription/use-transcription-state";
import styles from "./engine-status-line.module.css";

/**
 * The one status line spec §8 asks for, fed by `transcription:state-changed`.
 *
 * Two independent facts, joined rather than collapsed (spec §7's "what closing
 * loses"): what the engine is doing with the work it already accepted, and
 * whether a channel still has open audio. "Speech in progress" therefore stays
 * visible at a processing count of zero — an empty queue is never a claim that
 * every captured word is saved.
 *
 * Its own module now, rather than a private function inside
 * `live-thread-panel.tsx`: the session window's panel shows the same line
 * (`features/panel/thread-tab.tsx`) and the base app's Overlay tab still
 * shows it too. `data-testid="engine-status"` and `data-status` are the
 * handles the e2e replay suite reads — a second `role="status"` now lives in
 * the same window (the widget's Stop warning), so every selector for either
 * goes through the test id, never through the role.
 */
export function EngineStatusLine() {
  const t = useTranslations();
  const engine = useTranscriptionState();
  const processing = engine.queueDepth + (engine.inFlight ? 1 : 0);

  const parts: string[] = [];
  if (engine.status === "preparing") parts.push(t("transcription.preparing"));
  else if (engine.status === "ready")
    parts.push(
      processing > 0
        ? t("transcription.processing", { count: processing })
        : t("transcription.listening"),
    );
  else if (engine.status === "error")
    parts.push(t("transcription.error", { detail: engine.detail ?? "" }));
  else parts.push(t("transcription.stopped"));
  if (engine.speakingChannels.length > 0) parts.push(t("transcription.speaking"));

  return (
    <p
      className={styles.engineStatus}
      role="status"
      data-testid="engine-status"
      data-status={engine.status}
    >
      {parts.join(" · ")}
    </p>
  );
}

import { type MessageKey, useTranslations } from "@invisible-assistant/i18n";
import { HEALTH_REASON_KEY, lostSeconds } from "@renderer/features/transcription/health-copy";
import { useTranscriptionState } from "@renderer/features/transcription/use-transcription-state";
import type { TranscriptionHealth } from "@shared/types";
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
 * Its own module rather than a private function inside the panel that shows
 * it: the session window's Thread tab (`features/panel/thread-tab.tsx`) is
 * its one mount point today, and it was extracted here while the old shell
 * still had a second one. `data-testid="engine-status"` and `data-status`
 * are the handles the e2e replay suite reads — a second `role="status"`
 * lives in the same window (the widget's Stop warning), so every selector
 * for either goes through the test id, never through the role.
 */
export function EngineStatusLine() {
  const t = useTranslations();
  const engine = useTranscriptionState();
  const { health } = engine;
  const processing = engine.queueDepth + (engine.inFlight ? 1 : 0);
  const working =
    processing > 0
      ? t("transcription.processing", { count: processing })
      : t("transcription.listening");

  // What the line says comes from health (ADR-0035) and its reason keys, never
  // from `detail`: that is the engine's raw message, kept for the log.
  const parts: string[] = [];
  switch (health.state) {
    case "starting":
      parts.push(t("transcription.preparing"));
      break;
    case "live":
      parts.push(working);
      break;
    case "degraded": {
      parts.push(working);
      const [key, values] = degradedDetail(health);
      // The cause is itself a key: translated first, then placed in the sentence.
      const cause = values?.["cause"];
      parts.push(
        t(
          key,
          values && typeof cause === "string"
            ? { ...values, cause: t(cause as MessageKey) }
            : values,
        ),
      );
      break;
    }
    case "recovering":
      parts.push(
        health.reason === "all-inputs-lost"
          ? t("transcription.reconnecting")
          : t("transcription.restarting"),
      );
      break;
    case "down":
      parts.push(t(HEALTH_REASON_KEY[health.reason ?? "engine-crashed"]));
      break;
    case "paused":
      parts.push(t("transcription.paused"));
      break;
    case "stopped":
      parts.push(t("transcription.stopped"));
      break;
  }
  if (engine.speakingChannels.length > 0) parts.push(t("transcription.speaking"));

  return (
    <p
      className={styles.engineStatus}
      role="status"
      data-testid="engine-status"
      data-status={engine.status}
      data-health={health.state}
    >
      {parts.join(" · ")}
    </p>
  );
}

/** Which input went, or how much audio was lost and why — as a key and its values. */
function degradedDetail(
  health: TranscriptionHealth,
): [MessageKey, Record<string, string | number>?] {
  if (health.reason === "input-lost" || health.reason === "input-silent") {
    const silent = health.reason === "input-silent";
    const mic = health.channels.mic === (silent ? "silent" : "lost");
    if (mic) return [silent ? "transcription.micSilent" : "transcription.micLost"];
    return [silent ? "transcription.systemSilent" : "transcription.systemLost"];
  }
  return [
    "transcription.missedAudio",
    {
      seconds: lostSeconds(health.lost.ms),
      cause: HEALTH_REASON_KEY[health.reason ?? "segment-failed"],
    },
  ];
}

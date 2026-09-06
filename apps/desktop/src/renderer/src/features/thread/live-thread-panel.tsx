import { useEffect, useRef, useState } from "react";
import { useTranslations } from "@invisible-assistant/i18n";
import { AskPanel } from "@renderer/features/ask/ask-panel";
import { SessionControls } from "@renderer/features/session/session-controls";
import { useSession } from "@renderer/features/session/session-context";
import { useTranscriptionState } from "@renderer/features/transcription/use-transcription-state";
import { Button } from "@renderer/ui/button";
import { ThreadView, type ThreadViewHandle } from "./thread-view";
import styles from "./live-thread-panel.module.css";
import { useThreadEvents } from "./use-thread-events";

/**
 * Composes the session lifecycle (`SessionControls`, Phase 9), the live
 * event source (`useThreadEvents`), the pure renderer (`<ThreadView>`),
 * shortcut-driven navigation, and the manual-screenshot button into the one
 * surface `<ShellPage>` actually mounts. `<ThreadView>` itself stays
 * presentational (`events` in, rows out) — everything IPC-shaped lives here,
 * one layer up, so the equivalence test can exercise `<ThreadView>` directly
 * without this component's own live wiring.
 */
export function LiveThreadPanel() {
  const t = useTranslations();
  const { currentSession } = useSession();
  const events = useThreadEvents(currentSession?.sessionId ?? null);
  const threadRef = useRef<ThreadViewHandle>(null);
  const [isCapturing, setIsCapturing] = useState(false);
  const [captureError, setCaptureError] = useState<string | null>(null);
  const sessionActive = currentSession !== null;

  // Shortcut-driven navigation (previous/next answer, scroll up/down): the
  // main process has no DOM of its own to scroll or bubble to focus, so it
  // only ever broadcasts which action fired — src/main/index.ts's
  // `shortcutHandlers` is the other end of this channel.
  useEffect(
    () =>
      window.api.thread.onNavigate((action) => {
        switch (action) {
          case "previous-answer":
            threadRef.current?.focusPreviousAnswer();
            break;
          case "next-answer":
            threadRef.current?.focusNextAnswer();
            break;
          case "scroll-up":
            threadRef.current?.scrollBy("up");
            break;
          case "scroll-down":
            threadRef.current?.scrollBy("down");
            break;
        }
      }),
    [],
  );

  const captureScreenshot = async (): Promise<void> => {
    setIsCapturing(true);
    setCaptureError(null);
    try {
      const event = await window.api.thread.captureScreenshot();
      if (!event) setCaptureError(t("thread.captureUnavailable"));
    } catch (error) {
      setCaptureError(error instanceof Error ? error.message : String(error));
    } finally {
      setIsCapturing(false);
    }
  };

  return (
    <section className={styles.panel}>
      <SessionControls />
      <EngineStatusLine />
      <ThreadView ref={threadRef} events={events} />
      <div className={styles.controls}>
        <Button
          type="button"
          variant="secondary"
          disabled={isCapturing || !sessionActive}
          onClick={() => void captureScreenshot()}
        >
          {isCapturing ? t("thread.capturing") : t("thread.captureButton")}
        </Button>
        {captureError && <p className={styles.error}>{captureError}</p>}
      </div>
      <AskPanel disabled={!sessionActive} />
    </section>
  );
}

/**
 * The one status line spec §8 asks for, fed by `transcription:state-changed`.
 *
 * Two independent facts, joined rather than collapsed (spec §7's "what closing
 * loses"): what the engine is doing with the work it already accepted, and
 * whether a channel still has open audio. "Speech in progress" therefore stays
 * visible at a processing count of zero — an empty queue is never a claim that
 * every captured word is saved.
 */
function EngineStatusLine() {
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

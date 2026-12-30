import { useMemo } from "react";
import { useLocale, useTranslations } from "@invisible-assistant/i18n";
import type { PendingAsk } from "@renderer/features/ask/ask-panel";
import { useLiveCaptions } from "@renderer/features/transcription/use-live-captions";
import { EngineStatusLine } from "@renderer/features/thread/engine-status-line";
import { formatClockTime } from "@renderer/features/thread/format-clock-time";
import { LiveCaptionBubble } from "@renderer/features/thread/live-caption-bubble";
import { ThreadView } from "@renderer/features/thread/thread-view";
import type { AskPendingDecision } from "@shared/types/ask";
import {
  resolveSessionSpeakers,
  type CaptureChannel,
  type FreeSessionsRefusal,
  type SessionEvent,
  type SessionSpeakers,
  type VoiceId,
} from "@shared/types";
import styles from "./panel.module.css";

/**
 * The panel's Thread tab: what was said, what was asked and what the
 * checklist noticed, as it happens (spec "The panel — Thread").
 *
 * The rows are `<ThreadView>`'s, unchanged — the same component the History
 * detail view renders, so a stored session and this live one still go
 * through one renderer (`thread-view.tsx`'s own doc comment, and
 * `thread-view.equivalence.test.tsx`). What this tab adds is
 * the things that only make sense while a call is running: where the session
 * began, what the engine is doing right now, and — with live captions on —
 * what is being said right now.
 *
 * The engine status line sits above the divider, at the very top of the tab:
 * a person who wonders whether any of this is working looks here first (spec
 * "The panel"). The divider belongs to the thread beneath it.
 *
 * The `thread:navigate` subscription lives here because main broadcasts only
 * which action fired (it has no DOM to scroll), and the mounted thread is
 * what answers it. This is the app's one subscriber now that the old shell's
 * live thread is gone.
 */
/** Whose committed `speech` events a channel's caption turns into. */
const SPEAKER: Record<CaptureChannel, "me" | "them"> = { mic: "me", system: "them" };

export function ThreadTab({
  events,
  sessionId,
  sessionStartedAt,
  pendingAsk,
  onExplain,
  pendingExplanation,
  failedExplainParentAskId,
  failedExplainMessage,
  failedExplainCode,
  onCancelPending,
  onResolvePending,
  speakers,
  onRenameSpeaker,
  speakerSuggestions,
}: {
  events: readonly SessionEvent[];
  /** The running session: captions of any other are ignored. */
  sessionId: string | null;
  /** `CurrentSession.startedAt` — main's own timestamp, never one this window invents. */
  sessionStartedAt: number | null;
  /**
   * The in-flight exchange, rendered as an ordinary row so the question and
   * the answer arriving under it read the same as every completed one. It is
   * renderer-only: the durable event replaces it through the normal IPC
   * broadcast, and it carries no `mode`, so no source badge claims anything
   * about a request that has not finished.
   *
   * Not synthesized when `action === "explain"` — an explanation is not a
   * row of its own, it renders under its parent answer via
   * `pendingExplanation` instead.
   */
  pendingAsk?: (PendingAsk & { t: number }) | null;
  /** Forwarded to `ThreadView` — see its own doc comment. */
  onExplain?: (askId: string) => void;
  pendingExplanation?: { parentAskId: string; text: string } | null;
  /** Which row's own explain run just failed, if any — forwarded to `ThreadView`. */
  failedExplainParentAskId?: string | null;
  /** The specific failure message for the row named above, if any — forwarded to `ThreadView`. */
  failedExplainMessage?: string | null;
  /** The free-sessions code of the refused explanation, forwarded to `ThreadView`. */
  failedExplainCode?: FreeSessionsRefusal | null;
  /** Ends the pending row's own in-flight ask — forwarded to `ThreadView`'s `pendingRowControls`. */
  onCancelPending?: () => void;
  /** Answers the pending row's own pending-speech decision — forwarded alongside `onCancelPending`. */
  onResolvePending?: (decision: AskPendingDecision) => void;
  /** Per-call speaker sidecar (ADR-0096), forwarded to the thread and live captions. */
  speakers?: SessionSpeakers | null;
  /** Saves a speaker name from the live thread. */
  onRenameSpeaker?: (voiceId: VoiceId, name: string | null) => void;
  /** Recent names from the same Thread and Profile, for rename suggestion pills. */
  speakerSuggestions?: readonly string[];
}) {
  const t = useTranslations();
  const locale = useLocale();
  const resolved = useMemo(
    () => resolveSessionSpeakers(events, speakers ?? null),
    [events, speakers],
  );
  // Main removes a caption only after the event replacing it is appended, but
  // the two arrive as separate messages: a caption whose turn is already in
  // `events` is dropped here, so the sentence is never on screen twice. Both
  // carry the segment's own start time.
  const captions = useLiveCaptions(sessionId).filter(
    (caption) =>
      !events.some(
        (event) =>
          event.kind === "speech" &&
          event.speaker === SPEAKER[caption.channel] &&
          event.t >= caption.startedAt,
      ),
  );
  return (
    <div className={styles.threadTab}>
      <EngineStatusLine />
      {sessionStartedAt !== null && (
        <p className={styles.startedDivider} data-testid="panel-session-started">
          {t("panel.sessionStarted", { time: formatClockTime(locale, sessionStartedAt) })}
        </p>
      )}
      <ThreadView
        tail={
          captions.length > 0
            ? captions.map((caption) => (
                <LiveCaptionBubble
                  key={caption.channel}
                  channel={caption.channel}
                  text={caption.text}
                  resolvedSpeaker={
                    caption.voiceId
                      ? resolved.resolveVoice(SPEAKER[caption.channel], caption.voiceId)
                      : null
                  }
                />
              ))
            : undefined
        }
        tailKey={captions.map((caption) => `${caption.channel}:${caption.text}`).join("\n")}
        events={
          pendingAsk && pendingAsk.action !== "explain"
            ? [
                ...events,
                {
                  kind: "ask",
                  t: pendingAsk.t,
                  question: pendingAsk.question,
                  action: pendingAsk.action,
                  answer: pendingAsk.answer,
                  ...(pendingAsk.askId ? { askId: pendingAsk.askId } : {}),
                },
              ]
            : events
        }
        className={styles.threadScroll}
        speakers={speakers ?? null}
        onRenameSpeaker={onRenameSpeaker}
        speakerSuggestions={speakerSuggestions}
        onExplain={onExplain}
        pendingExplanation={pendingExplanation}
        failedExplainParentAskId={failedExplainParentAskId}
        failedExplainMessage={failedExplainMessage}
        failedExplainCode={failedExplainCode}
        pendingRowControls={
          pendingAsk && pendingAsk.action !== "explain"
            ? {
                t: pendingAsk.t,
                searching: pendingAsk.searching,
                decision: pendingAsk.decision,
                // Stop/Cancel only while the run is live; a settled row has
                // nothing left to stop.
                onCancel: pendingAsk.settled ? undefined : onCancelPending,
                unsaved: pendingAsk.unsaved,
                onResolvePending: onResolvePending,
              }
            : null
        }
      />
    </div>
  );
}
